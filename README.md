<p align="center"><img src="docs/logo.svg" alt="Logo Ventil" width="112"></p>

<h1 align="center">Ventil</h1>

<p align="center">
  <a href="https://github.com/indiecritical-lab/ventil/actions/workflows/ci.yml"><img src="https://github.com/indiecritical-lab/ventil/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.bestpractices.dev/projects/18092"><img src="https://www.bestpractices.dev/projects/18092/badge" alt="OpenSSF Best Practices"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/indiecritical-lab/ventil"><img src="https://api.scorecard.dev/projects/github.com/indiecritical-lab/ventil/badge" alt="OpenSSF Scorecard"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue" alt="Licence AGPL-3.0"></a>
</p>

Ventil est un petit outil que j'ai écrit pour gérer la trésorerie de mes sociétés. Chaque mois, il me dit combien mettre de côté pour la TVA, l'URSSAF et l'IS + CFE, et ce qu'il me reste vraiment et tourne sur mon serveur.

Il convient aux gérants majoritaires de SARL, aux associés uniques d'EURL, aux présidents de SAS/SASU et aux gérants de SCI. L'interface est en français, avec une version anglaise.

> *English: Ventil is a self-hosted monthly cash allocation tool for French company owners. **[Read this documentation in English](README.en.md).***

> [!WARNING]
> **Ventil donne des estimations, pas un conseil comptable ou fiscal.** Les règles sont simplifiées (voir [docs/MATH.md](docs/MATH.md)) et peuvent être fausses dans votre cas. Vérifiez les montants avec votre expert-comptable.

## Pourquoi

Je voulais savoir, chaque mois et à partir de ce que mes factures avaient vraiment rapporté, combien mettre de côté : TVA, URSSAF, IS, en tenant compte des charges, de ma rémunération et de mon compte courant d'associé. Je n'ai trouvé aucun service ni simulateur qui le fasse. Je voulais aussi, chaque mois, un PDF à classer avec ma comptabilité qui montre d'un coup d'œil la santé de la société : chiffres du mois, réserves, trésorerie, compte courant. Le détail des transactions et les justificatifs, un export Qonto le donne déjà ; ce qui manquait, c'était cette vue d'ensemble. J'ai donc mis en place Ventil.

## Aperçu

<p align="center"><img src="docs/screenshots/month-flow.gif" width="800" alt="Le mois en trois étapes : saisir le chiffre d'affaires, les charges et la rémunération, cocher les virements vers les poches TVA, URSSAF et IS + CFE, puis clôturer avec le PDF du mois"></p>

<p align="center"><sub>Un mois en trois étapes : <b>Saisir</b> les chiffres, <b>Virer</b> vers les poches, <b>Clôturer</b> avec le PDF du mois. Données fictives.</sub></p>

<p align="center"><img src="docs/screenshots/bank-import.gif" width="800" alt="Import des transactions Qonto : lignes à vérifier, application au formulaire, enregistrement du mois, virements vers les poches, puis export ZIP"></p>

<p align="center"><sub>Import des transactions depuis Qonto (API ou export CSV ; ici un CSV fictif) : les lignes à vérifier, l'application au formulaire, les virements vers les poches, puis le ZIP du mois (PDF, FEC et justificatifs).</sub></p>

<table>
  <tr>
    <td><a href="docs/screenshots/month-light.png"><img src="docs/screenshots/month-light.png" width="400" alt="Page du mois : les trois poches et la trésorerie disponible"></a></td>
    <td><a href="docs/screenshots/month-dark.png"><img src="docs/screenshots/month-dark.png" width="400" alt="Page du mois en thème sombre"></a></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/history.png"><img src="docs/screenshots/history.png" width="400" alt="Historique mensuel avec les cumuls"></a></td>
    <td><a href="docs/screenshots/plan.png"><img src="docs/screenshots/plan.png" width="400" alt="Planification : état de l'installation et calendrier des échéances"></a></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/forecast.png"><img src="docs/screenshots/forecast.png" width="400" alt="Prévision de trésorerie et factures à encaisser"></a></td>
    <td><a href="docs/screenshots/monthly-pdf-1.png"><img src="docs/screenshots/monthly-pdf-1.png" width="400" alt="Relevé mensuel en PDF : chiffres du mois et virements vers les poches"></a></td>
  </tr>
</table>

Le relevé mensuel en PDF, page par page :

<table>
  <tr>
    <td><a href="docs/screenshots/monthly-pdf-1.png"><img src="docs/screenshots/monthly-pdf-1.png" width="200" alt="Page 1 : chiffres du mois et virements vers les poches"></a></td>
    <td><a href="docs/screenshots/monthly-pdf-2.png"><img src="docs/screenshots/monthly-pdf-2.png" width="200" alt="Page 2 : trésorerie du compte principal et TVA par taux"></a></td>
    <td><a href="docs/screenshots/monthly-pdf-3.png"><img src="docs/screenshots/monthly-pdf-3.png" width="200" alt="Page 3 : charges par catégorie, immobilisations et compte courant"></a></td>
    <td><a href="docs/screenshots/monthly-pdf-4.png"><img src="docs/screenshots/monthly-pdf-4.png" width="200" alt="Page 4 : détail des lignes bancaires"></a></td>
  </tr>
</table>

*Données de démonstration fictives. Cliquez pour agrandir.*

## Ce qu'il fait

- **Le mois.** Je saisis le chiffre d'affaires encaissé, les charges et ma rémunération nette (ou je les importe depuis Qonto). Ventil calcule les trois virements vers les sous-comptes, avec le montant et le libellé à copier, et ce qui reste disponible. Les apports et remboursements du compte courant d'associé, les immobilisations et les autres mouvements de trésorerie sont pris en compte.
- **L'historique.** Chaque mois est enregistré avec ses paramètres du moment. On y voit les cumuls, l'URSSAF provisionnée face aux prélèvements (de quoi payer la régularisation l'année suivante), les modifications et un export CSV.
- **La planification.** Les prochaines échéances TVA, URSSAF, IS et CFE et si les poches suffiront, une projection de fin d'année, les factures à encaisser, une prévision de trésorerie et un simulateur rémunération / dividendes ([docs/PLANNING.md](docs/PLANNING.md)).
- **Le relevé du mois.** Un PDF à classer chaque mois : chiffres du mois, virements vers les poches, trésorerie, TVA par taux, compte courant, et le détail des transactions (avec les justificatifs Qonto si on veut). Plus un fichier Excel ou PDF pour l'année, pour l'expert-comptable, avec le compte du plan comptable de chaque ligne, et un export FEC (journal de banque) que son logiciel sait importer.
- **Plusieurs sociétés.** SARL, EURL, SAS, SASU et SCI, à l'IS ou à l'IR, chacune avec ses chiffres ([docs/COMPANIES.md](docs/COMPANIES.md)).
- Le reste : base chiffrée et sauvegardée chaque jour, mot de passe, thème sombre, et ça marche sur téléphone.

## Installation avec Docker

```bash
git clone https://github.com/indiecritical-lab/ventil.git
cd ventil
cp .env.example .env
# Remplacez les trois secrets d'exemple (APP_PASSWORD, SESSION_SECRET, VENTIL_ENCRYPTION_KEY) ; pour les deux clés : openssl rand -hex 32
docker compose up -d --build
```

Ensuite, ouvrez http://localhost:3000 et connectez-vous.

Chaque version est aussi publiée en image prête à l'emploi pour amd64 et arm64 : `ghcr.io/indiecritical-lab/ventil:1`. Pour l'utiliser, remplacez les lignes `build: .` et `pull_policy: build` de `docker-compose.yml` par `image: ghcr.io/indiecritical-lab/ventil:1`.

Toutes les données sont dans le dossier `./data` : la base `ventil.db`, les copies quotidiennes dans `backups/`, les justificatifs (Qonto et ajoutés à la main) dans `receipts/`, et `.ventil-key` si vous n'avez pas défini de clé. C'est ce dossier qu'il faut sauvegarder.

Pour mettre à jour :

```bash
git pull
docker compose up -d --build
```

L'image se construit sur place (Node 26). Le conteneur démarre en root le temps de donner le dossier de données à `PUID:PGID`, puis lance le serveur sous cet utilisateur.

## Configuration

Dans `.env` à côté de `docker-compose.yml`, ou dans votre outil de déploiement.

| Variable | Par défaut | Rôle |
| --- | --- | --- |
| `APP_PASSWORD` | *(exigée par compose)* | Mot de passe ou code PIN de l'écran de connexion. Hors Docker, une valeur vide désactive la connexion : à réserver au développement local. |
| `SESSION_SECRET` | *(vide)* | Signe le cookie de session. Le changer, ou changer `APP_PASSWORD`, déconnecte toutes les sessions. |
| `VENTIL_ENCRYPTION_KEY` | *(vide)* | Chiffre la base de données, ses copies quotidiennes et les clés API Qonto. Mettez une longue chaîne aléatoire (`openssl rand -hex 32`) et **gardez-en une copie hors du serveur** : sans elle, la base et les sauvegardes sont illisibles. Si elle est vide, `SESSION_SECRET` est utilisé, sinon une clé aléatoire écrite dans `<dossier de données>/.ventil-key`, à côté de la base (moins protecteur). |
| `COOKIE_SECURE` | auto | `true` ou `false` force l'attribut `Secure` du cookie. En auto, il suit le protocole de la requête, `X-Forwarded-Proto` compris. |
| `VENTIL_PORT` | `3000` | Port publié sur l'hôte par `docker-compose.yml`. |
| `VENTIL_DATA_DIR` | `./data` | Dossier de l'hôte monté sur `/app/data`. Un chemin absolu permet de garder les données ailleurs. |
| `BACKUP_KEEP` | `30` | Nombre de copies quotidiennes gardées. `0` désactive la copie automatique. |
| `PUID` / `PGID` | `1000` | Utilisateur et groupe du serveur dans le conteneur. |
| `DATABASE_PATH` | `./data/ventil.db` | Fichier SQLite. Le fichier compose le fixe à `/app/data/ventil.db`. |
| `BACKUP_DIR` | `<dossier de données>/backups` | Emplacement des copies quotidiennes. |
| `RECEIPTS_DIR` | `<dossier de données>/receipts` | Emplacement des justificatifs Qonto téléchargés pour le relevé mensuel. |

Une session dure 30 jours. Après 10 mauvais mots de passe depuis une même IP (ou 30 au total) en 15 minutes, la connexion est bloquée jusqu'à la fin de ces 15 minutes. Si Ventil est accessible depuis internet, prenez une vraie phrase de passe plutôt qu'un code PIN.

## Derrière un reverse proxy

Ventil sert du HTTP simple sur le port 3000 : le HTTPS se fait sur le proxy. Le proxy doit transmettre `Host`, `X-Forwarded-Proto` et `X-Forwarded-For`, dont dépendent les redirections et le cookie. Ventil doit être à la racine d'un domaine ou sous-domaine, pas dans un sous-chemin.

```caddy
ventil.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

```nginx
server {
    server_name ventil.example.com;
    listen 443 ssl;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

La limite de tentatives de connexion lit la dernière adresse de `X-Forwarded-For`, celle qu'ajoute le proxy : ne mettez pas le conteneur directement sur internet sans proxy devant. Si le proxy est sur la même machine, publiez le port sur localhost seulement (`"127.0.0.1:3000:3000"`).

## Qonto

Facultatif : sans Qonto, on saisit les chiffres à la main.

- **API.** Créez une clé dans Qonto (*Intégrations et partenariats › Clé API*) et saisissez-la dans *Paramètres › Clés API Qonto*, pour chaque société. Ventil ne fait que lire : `GET /v2/organization` et `GET /v2/transactions`, depuis le serveur. La clé est stockée chiffrée et ne revient jamais au navigateur.
- **CSV.** Faites un *Export complet des données* dans Qonto et ouvrez le fichier depuis le panneau d'import. Il est lu dans le navigateur, pas envoyé au serveur.

Ventil propose un classement pour chaque transaction (recette, charge ou exclue) et met en haut celles à vérifier : virements entre vos comptes, URSSAF et impôts, rémunération, emprunts, capital, remboursements, TVA manquante. Rien n'est enregistré avant que vous n'enregistriez le mois.

**Justificatifs ajoutés à la main.** Avec un CSV, Qonto ne fournit pas les justificatifs : dans la revue des lignes (pendant l'import ou plus tard avec « Revoir les N lignes importées »), le bouton *+ Ajouter* de chaque ligne joint une facture ou un reçu (PDF, JPEG ou PNG, 10 Mo maximum). Ils sont gardés dans `receipts/manual/` du dossier de données et ajoutés au PDF et au ZIP du mois comme ceux de Qonto.

## Sécurité

- Un seul mot de passe (`APP_PASSWORD`), avec une limite de tentatives : 10 par adresse et 30 au total par quart d'heure, comptées dès leur arrivée. Un navigateur déjà connecté une fois garde ses propres essais, même si quelqu'un d'autre bloque le formulaire. Préférez une vraie phrase de passe à un code PIN. Le cookie de session est signé, `HttpOnly` et `SameSite=Lax`. « Se déconnecter » invalide la session pour de bon, et Paramètres › « Déconnecter tous les appareils » ferme toutes les sessions. Les modifications venant d'un autre site sont refusées, et l'application ne s'affiche pas dans un cadre.
- **La base est chiffrée** avec SQLCipher (AES-256, format SQLCipher 4), journal et copies quotidiennes compris : sans la clé, une copie du fichier est illisible. Une base en clair d'une version précédente est chiffrée au premier démarrage. Les anciennes copies quotidiennes restent en clair : supprimez-les.
- La clé, c'est `VENTIL_ENCRYPTION_KEY`. Gardez-la hors du dossier de données, et une copie dans un gestionnaire de mots de passe. Sans elle, la clé est écrite dans `.ventil-key` à côté de la base, et une copie du dossier suffit à tout lire : le contrôle de santé vous le signale. Si vous changez de clé, laissez l'ancienne disponible au premier démarrage : Ventil rechiffre alors la base avec la nouvelle.
- Les clés API Qonto sont chiffrées une seconde fois (AES-256-GCM) et ne reviennent jamais au navigateur.
- Les fichiers du dossier de données ne sont lisibles que par l'utilisateur du serveur.
- Une politique de sécurité du contenu (CSP) stricte : seuls les scripts de Ventil s'exécutent (avec un nonce par requête), et la page ne peut se connecter à aucun autre site.
- Le conteneur tourne en lecture seule, sans aucune capacité Linux pour le serveur, avec `no-new-privileges`. Les fichiers de l'application appartiennent à root : le serveur ne peut pas les modifier.
- Pour ouvrir la base avec un autre outil (DB Browser for SQLite en mode SQLCipher 4, `sqlcipher`), voici comment obtenir sa phrase de passe : `node -e "const c=require('crypto');const k=c.hkdfSync('sha256',process.argv[1],'ventil','ventil secrets v1',32);console.log(Buffer.from(c.hkdfSync('sha256',Buffer.from(k),'','ventil database',32)).toString('base64url'))" "$VENTIL_ENCRYPTION_KEY"`.
- Le chiffrement ne protège pas d'un serveur compromis : quelqu'un qui contrôle la machine lit les données.
- Ce qui dépend de vous : le HTTPS et l'en-tête `Strict-Transport-Security` sur le reverse proxy, ne pas publier le port 3000 directement sur internet, un mot de passe long, et la mise à jour régulière de Ventil et de l'hôte. Pour aller plus loin, gardez Ventil derrière un VPN ou un accès authentifié (Tailscale, Authelia, Cloudflare Access…).

Les pratiques de sécurité du projet sont vérifiées en continu : CodeQL et OpenSSF Scorecard à chaque modification, Dependabot pour les dépendances, et le badge OpenSSF Best Practices ci-dessus. Chaque version publie une image Docker avec une provenance signée, et une archive des sources avec sa provenance SLSA niveau 3 (fichier `.intoto.jsonl`), vérifiable avec `slsa-verifier verify-artifact ventil-X.Y.Z.tar.gz --provenance-path ventil-X.Y.Z.tar.gz.intoto.jsonl --source-uri github.com/indiecritical-lab/ventil`.

Si vous trouvez une faille, signalez-la en privé avec le bouton *Report a vulnerability* de l'onglet Security (voir [SECURITY.md](SECURITY.md)), jamais dans une issue publique.

## Sauvegardes et restauration

Une copie par jour dans `backups/` : Ventil vérifie au démarrage puis toutes les heures, et l'écrit si elle manque (avec `VACUUM INTO`, donc chiffrée avec la même clé). La page Planification montre la dernière copie, avec un bouton *Sauvegarder maintenant* et un lien de téléchargement.

Pour restaurer : Planification › Sauvegardes et exports › **Restaurer une sauvegarde**, puis choisissez le fichier `.db`. Cela marche aussi sur une nouvelle installation (lien sous l'historique vide). Ventil vérifie le fichier, garde une copie de la base actuelle (`ventil-AAAA-MM-JJ-avant-restauration-HHMMSS.db`) puis remplace toutes les données, toutes sociétés comprises. Si la copie vient d'une installation avec une autre clé, indiquez sa `VENTIL_ENCRYPTION_KEY` (ou son `SESSION_SECRET`, ou le contenu de son `.ventil-key`) : elle sert aussi à relire les clés API Qonto. Le fichier fait 10 Mo au plus. Les justificatifs (`receipts/`) ne sont pas dans la copie : copiez ce dossier à part.

À la main : arrêtez le conteneur, remplacez `ventil.db` par la copie (et supprimez `ventil.db-wal` et `ventil.db-shm` s'ils existent), puis redémarrez. Il faut la clé avec laquelle la copie a été faite.

`GET /api/health` répond `{"ok":true}` sans connexion ; le `HEALTHCHECK` Docker s'en sert.

## Développement

```bash
npm install
npm run dev      # http://localhost:3000 ; sans APP_PASSWORD, pas d'écran de connexion
npm test         # vitest
npm run lint     # ESLint
npm run typecheck
npm run format   # Prettier
```

Next.js (App Router), React, Tailwind CSS, SQLite chiffré via better-sqlite3-multiple-ciphers, pdf-lib et ExcelJS. `PDF_OUT=/tmp/ventil npm test` garde les PDF générés par les tests, pour les regarder.

```
src/
  app/                 pages et routes API
  components/          page du mois, page Planification, paramètres, mise en page, UI commune
  lib/
    pockets/           la répartition mensuelle (fonctions pures)
    planning/          soldes, projection, échéances, prévision, simulateur (fonctions pures)
    bank/              client API Qonto, lecture du CSV, import des transactions, justificatifs
    export/            fichiers CSV, Excel et PDF
    server/            base de données, société courante, authentification, sauvegardes, diagnostic
    i18n/              textes français et anglais
  proxy.ts             contrôle du mot de passe
docs/                  détail des calculs
```

Pour contribuer, lisez [CONTRIBUTING.md](CONTRIBUTING.md). Les failles de sécurité se signalent en privé, voir [SECURITY.md](SECURITY.md).

Une chose à savoir avant de toucher au code : toute requête sur les données d'une société passe par `cid()` (`src/lib/server/scope.ts`). Les routes API sont enveloppées par `scoped()` et les pages par `withCompany()`, dans `src/lib/server/request.ts`.

## Comment les montants sont calculés

- **Poche TVA** = TVA collectée − TVA déductible.
- **Poche URSSAF** = rémunération nette × taux de réserve (environ 45 %, 30 % la première année avec l'ACRE), jamais en dessous des cotisations minimales annuelles réparties sur les mois.
- **Poche IS + CFE** = IS sur (CA HT − charges HT − rémunération nette − provision URSSAF), au taux réduit jusqu'au seuil puis au taux normal, plus la provision mensuelle de CFE.
- **Disponible** = encaissements − décaissements − rémunération nette − les trois virements.

Le détail, les hypothèses et les sources sont dans [docs/MATH.md](docs/MATH.md).

## Licence

[GNU AGPL v3.0](LICENSE). Vous pouvez l'utiliser, le modifier et le partager. Si vous proposez une version modifiée à d'autres personnes comme service en ligne, partagez aussi son code.
