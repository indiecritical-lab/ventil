# La page du mois et la planification (`/plan`)

Logique dans `src/lib/planning/` (tests dans `planning/planning.test.ts`). Tout ici est une **estimation à vérifier avec l'expert-comptable**, pas un conseil fiscal. Règles vérifiées en décembre 2026.

## La page du mois

Elle se suit en trois étapes : **Saisir**, **Virer**, **Clôturer**.

- **Saisir.** Les chiffres du mois, tapés à la main ou importés de Qonto. Un mois pas encore enregistré estime son chiffre d'affaires à partir des factures suivies (voir « Factures à encaisser ») ; l'import le remplace par le vrai montant encaissé. Les modifications non enregistrées sont gardées comme brouillon sur cet appareil, par mois et par société, avec un bouton pour les annuler.
- **Virer.** Les virements vers chaque poche, à cocher une fois faits (table `transfers`, `GET/PUT /api/transfers`). Ventil garde le montant au moment où il a été coché et prévient si le montant du mois change ensuite. Ces coches ne servent qu'à suivre ce qui a été fait à la banque : aucun calcul ne les lit. Les prochaines échéances s'affichent à côté.
- **Clôturer.** Un graphique de flux montre où est allé l'argent du mois (charges, rémunération, chaque poche, ce qui reste), avec le relevé PDF et le journal des modifications.

**Début d'activité** (paramètre par société, `businessStart`, une date) : les mois d'avant ne s'ouvrent plus (flèches, sélecteurs, années de l'historique), le rappel des mois manquants part de ce mois-là, et les nouveaux mois commencent à 0, avec un chiffre d'affaires venant seulement des factures attendues.

## Impôts payés chaque mois

Chaque mois peut enregistrer la **TVA payée** et l'**IS / CFE payés** (facultatif), à côté du prélèvement URSSAF. L'import Qonto les remplit à partir des débits d'impôts : un débit qui parle de TVA / VAT / CA3 / CA12 est de la TVA, tout autre débit d'impôt est de l'IS/CFE (une supposition).

## Contrôle des poches

`attendu = solde d'ouverture + virements de tous les mois enregistrés − paiements saisis (TVA payée, prélèvements URSSAF, IS/CFE payés)`.

Un paiement que l'import bancaire a vu partir du compte principal (et non du sous-compte de la poche) n'est pas retiré de la poche : le mois garde cette part dans `paidFromMain` (colonne `paid_from_main_json`), et le contrôle l'indique sous l'attendu. Pour un brouillon importé avant cette règle, elle est relue dans ses lignes importées.

Deux modes (choix gardé dans ce navigateur, `checkRows` dans `src/lib/planning/balances.ts`) :

- **Début du mois** : les mois enregistrés avant le mois courant. C'est ce que chaque poche doit contenir au 1er du mois, au centime près une fois le mois dernier clos. Un mois courant enregistré en avance n'y compte pas.
- **Mois en cours** : la même chose, plus le mois courant simulé (`simulateMonth`) à partir de ce qui est déjà importé ou saisi : le brouillon du mois dans ce navigateur, sinon le mois enregistré. Le calcul est celui de la page du mois ; le mois n'étant pas fini, les montants sont partiels. L'attendu devient « À prévoir » et « Aligner sur la banque » est masqué, car l'écart vient en général des virements du mois pas encore faits. Le compte principal compte aussi le mois simulé (avec les vrais virements lus par l'import quand il y en a).

Le solde réel est saisi (et gardé dans ce navigateur) ou lu chez Qonto (`GET /api/qonto/balances`, `/v2/organization`) une fois chaque poche reliée à un sous-compte. « Aligner sur la banque » déplace le solde d'ouverture de la poche pour que l'attendu égale le réel.

## Projection de fin d'année

Les mois non enregistrés, du premier mois enregistré de l'année à décembre, sont supposés égaux à la moyenne des mois enregistrés ; les prélèvements URSSAF restants reprennent le dernier montant saisi (mensuel, ou trimestriel en février, mai, août et novembre). L'IS est l'IS annuel sur le bénéfice projeté. Régularisation URSSAF = poche URSSAF projetée (l'estimation par Ventil des vraies cotisations) − prélèvements provisionnels projetés.

## Calendrier des échéances (12 prochains mois)

| Paiement | Règle utilisée |
| --- | --- |
| TVA, régime normal | CA3 mensuelle (par défaut) ou trimestrielle, due un jour fixe (le 15 par défaut) du mois qui suit la période. Le régime simplifié (CA12 début mai + acomptes de 55 % en juillet et 40 % en décembre quand la TVA de l'année précédente atteint 1 000 €) ne s'applique que jusqu'en 2026 : il est supprimé au 1er janvier 2027 ([service-public A19171](https://entreprendre.service-public.gouv.fr/actualites/A19171)). |
| TVA en retard | Les périodes dont l'échéance est passée, moins toute la TVA payée saisie depuis l'année dernière, sur une seule ligne datée d'aujourd'hui. |
| URSSAF | Prélèvements provisionnels le 5 ou le 20, ou chaque trimestre les 5 février, mai, août et novembre, au dernier montant saisi. Régularisation de l'année N après la déclaration de revenus (mai–juin N+1), placée vers le 5 septembre N+1. |
| IS | Acomptes les 15 mars, juin, septembre et décembre = 25 % de l'IS du dernier exercice clos, quand il dépasse 3 000 € ; solde le 15 mai. Un premier exercice long (paramètre « Premier exercice clos le 31 décembre », non défini par défaut) n'a pas d'acompte ; son IS utilise le seuil du taux réduit proratisé à sa durée, et les acomptes suivants le ramènent à 12 mois. |
| CFE | 15 décembre ; acompte de 50 % le 15 juin quand la CFE de l'année précédente atteint 3 000 €. Pas due l'année de création. |

Une date tombant un week-end passe au lundi ; les jours fériés ne sont pas gérés. Les mois pas encore enregistrés prennent la moyenne des poches des 3 derniers mois enregistrés. Le solde de chaque poche part du solde attendu du contrôle des poches, ajoute le virement de chaque mois suivant le 1er du mois d'après, et retire les échéances précédentes.

## Rémunération ou dividendes

Un budget X (coût pour la société) partagé entre rémunération et dividendes, meilleur partage cherché par pas de 1 % :

- Rémunération : net = coût / (1 + taux URSSAF) ; impôt sur le revenu = TMI × 90 % × net.
- Dividendes : IS supplémentaire = IS(bénéfice) − IS(bénéfice − part en dividendes) ; puis PFU 2026 = 12,8 % d'impôt + 18,6 % de prélèvements sociaux (31,4 %). Au-delà de 10 % de (capital + primes d'émission + CCA), moins les dividendes déjà perçus dans l'année, des cotisations TNS au taux URSSAF remplacent les 18,6 %.

Non modélisé : les droits à la retraite, l'option pour le barème progressif, la réserve légale, la déductibilité des cotisations sur les dividendes.

## Rappel

La page du mois affiche un bandeau avec les mois terminés pas encore enregistrés (depuis le début d'activité, sinon depuis le premier mois enregistré), avec un bouton qui ouvre le mois et l'import, et les paiements dus dans les 7 prochains jours. Il peut être masqué jusqu'au lendemain.

## Factures à encaisser

Les factures envoyées et pas encore encaissées (client, numéro, montant TTC, dates d'émission et d'échéance). Elles servent au suivi : une facture devient du chiffre d'affaires quand elle est encaissée et que son mois est enregistré, puisque Ventil suit la trésorerie. D'ici là :

- la prévision de trésorerie la compte le mois de son échéance, ou le mois en cours si elle est en retard ;
- un mois pas encore enregistré estime son chiffre d'affaires avec les factures qui y tombent (`src/lib/planning/invoice-estimate.ts`) : une facture payée compte le mois du paiement, une facture non payée le mois de son échéance, et une facture en retard le mois en cours, jamais un mois passé.

« Encaissée » la marque comme encaissée (aujourd'hui), ce qui la sort de la prévision.

## Catégories de charges

L'import bancaire donne à chaque ligne de charge sa **catégorie de flux Qonto** (le premier niveau : « Matériel / Informatique » → « Matériel »). Les lignes que Qonto n'a pas classées (vide, « Autre », ou une ancienne valeur comme `online_service`) reçoivent une catégorie devinée d'après la contrepartie et la note (`src/lib/categories.ts`, une supposition). Le nom se change dans l'écran de revue (texte libre, avec les catégories déjà utilisées en suggestion). « Remplir les catégories de charges » est une case à part, pour qu'un import puisse remplir les catégories d'un mois enregistré sans toucher à ses chiffres. Le formulaire du mois a un éditeur « Par catégorie » sous les charges (ajouter, renommer, modifier ou supprimer une catégorie), c'est ainsi qu'on remplit à la main les mois enregistrés avant l'arrivée des catégories. Chaque mois garde le total HT par catégorie (`categories_json`, n'importe quel nom jusqu'à 80 caractères) ; cela ne change jamais le calcul des poches. Ce que le détail d'un mois ne couvre pas est « non classé » dans le récapitulatif annuel et l'export.

Un débit de charge de 500 € HT ou plus est signalé « Immobilisation ? » dans la revue, et coché comme équipement (3 ans) quand sa catégorie, sa contrepartie ou sa note ressemble à du matériel (matériel, informatique, ordinateur, écran, mobilier, LDLC, Apple Store…). Une supposition, à vérifier dans la revue.

## Prévision de trésorerie (3 ou 6 mois)

Logique dans `src/lib/planning/forecast.ts`. À partir du mois en cours : un mois enregistré garde ses chiffres ; un mois pas encore enregistré applique le calcul habituel de Ventil à la moyenne des 3 derniers mois enregistrés (encaissements TTC, charges HT avec leur taux de TVA effectif, rémunération nette), en enchaînant le seuil d'IS de l'année. Les factures non payées comptent le mois de leur échéance (celles en retard, le premier mois pas encore enregistré) ; en mode « moyenne + factures », elles remplacent la moyenne quand elles la dépassent ; en mode « factures seules », elles sont le seul chiffre d'affaires. Le calendrier des échéances tourne avec ces virements prévus ; ce qu'une poche ne couvre pas à une échéance est pris sur la trésorerie disponible (et comble le manque de cette poche pour les échéances suivantes). Cumul = trésorerie de départ (le solde du compte principal quand il est défini dans les paramètres, sinon une valeur saisie et gardée dans ce navigateur) + le disponible de chaque mois − les échéances non couvertes. Les mouvements de CCA et les équipements futurs ne sont pas prévus.

## Dossier pour l'expert-comptable

`GET /api/export/accountant?year=2026` (bouton dans « Sauvegardes et exports ») renvoie un classeur Excel dans la langue de l'interface : synthèse de l'année, détail mois par mois avec des totaux en formules SOMME, charges par catégorie, immobilisations (prix, dotation de l'année sur le plan complet, cumul, valeur nette comptable), mouvements et solde du compte courant d'associé, et les factures émises, dues ou encaissées dans l'année. Fait avec `exceljs`. `&format=pdf` donne le même contenu en PDF A4 paysage (`src/lib/export/accountant-pdf.ts`, `pdf-lib`, Helvetica standard), avec les mois en colonnes ; les notes des mois ne sont que dans le fichier Excel.

Les deux PDF partagent la mise en page de `src/lib/export/pdf.ts` : fin liseré de couleur en haut de chaque page, en-tête de société sur la première page puis rappel discret (société, document) sur les suivantes, sections numérotées (01, 02…) pour qu'on puisse y renvoyer, tuiles de chiffres clés (la dernière en couleur), tableaux à en-tête teinté avec zébrures légères, totaux en gras sous un filet, colonne « Total » de l'année en gras, tirets gris pour les montants nuls, pied de page avec la pièce Ventil et « Page n / N ». La synthèse en deux colonnes passe entière à la page suivante si elle ne tient pas, et les tableaux à deux ou trois colonnes (poste, montant) restent sur une demi-largeur. Sobre pour rester lisible imprimé en noir et blanc.

En-tête de la société : nom, SIREN/SIRET, adresse et logo (PNG ou JPEG, 1 Mo maximum) se règlent en bas des Paramètres (`CompanyFields`, `/api/company`, `/api/company/logo`) et sont stockés dans la table `companies`, le logo en BLOB pour que les sauvegardes quotidiennes l'incluent (`src/lib/server/company.ts`). Ils sont en tête de la première page des deux PDF, le nom remplace « Ventil » dans le rappel en haut des pages suivantes et devient l'auteur du PDF ; la feuille de synthèse Excel commence par eux. Noms de fichiers : « <Société> - Releve novembre 2026.pdf », « <Société> - Dossier comptable 2026.pdf/.xlsx » (« Ventil » sans nom), rendus sûrs pour un nom de fichier et envoyés en ASCII simple (accents retirés), car un `filename*` en UTF-8 faisait appeler le fichier « download » par Chromium.

Relevé mensuel : `GET /api/export/month?year=2026&month=11` (« Export PDF », à l'étape Clôturer, une fois le mois enregistré ; il utilise le mois enregistré, pas les modifications en cours). `src/lib/export/monthly-pdf.ts` : chiffres clés, virements vers les poches face aux paiements du mois, trésorerie du compte principal, TVA par taux (d'après les lignes importées, le taux effectif de chaque ligne arrondi au taux français le plus proche ; une note prévient quand le mois a été modifié après l'import et que le détail ne tombe plus juste), la note du mois, les charges par catégorie, les équipements qui s'amortissent ce mois-là, les mouvements du compte courant, et chaque ligne bancaire importée avec la façon dont Ventil l'a traitée (recette, charge, immobilisation, URSSAF, TVA, IS/CFE, rémunération, virement interne, CCA, exclue). Un mois sans lignes gardées le dit au lieu de lister les lignes.

Justificatifs, `&receipts=1` (case « Joindre les justificatifs Qonto », cochée par défaut, retenue dans le navigateur) : `src/lib/bank/receipts.ts`. La liste Qonto du mois demande `includes[]=attachments`, qui renvoie les pièces jointes de chaque transaction avec une URL de téléchargement valable 30 minutes (docs.qonto.com, « List transactions » et « Retrieve an attachment »), donc sans appel par justificatif. Les lignes enregistrées sont rapprochées des transactions Qonto par identifiant, par l'« ID de la transaction » du CSV, sinon par jour, sens et montant. Les fichiers sont téléchargés une fois dans `RECEIPTS_DIR` (nommés par identifiant de pièce jointe, avec un petit .json pour le nom et le type) et la correspondance lignes → pièces jointes du mois est gardée dans `index-YYYY-MM.json`, considérée fiable 10 minutes. Un PDF dont tous les justificatifs sont connus et sur le disque ne fait aucun appel à Qonto. Le tableau des lignes gagne une colonne « Justif. » (J1, J2…, « Manquant » pour une recette ou une charge sans justificatif, « Perdu » quand il est marqué perdu dans Qonto) et une liste « Justificatifs » ; les justificatifs JPEG (orientation EXIF appliquée), PNG et PDF sont ajoutés après le relevé avec une légende, les autres formats (HEIC…) sont listés « à joindre à part ». Sans clé API, ou si Qonto ne répond pas, le PDF est quand même produit et son introduction dit pourquoi les justificatifs manquent.

## Comptes du plan comptable et FEC

Chaque ligne bancaire importée reçoit un compte du plan comptable général (PCG), suggéré par Ventil (`src/lib/pcg.ts`) et modifiable dans la revue de l'import (case « Compte », vider pour revenir à la suggestion). Le choix est gardé avec les lignes du mois (`RowChoice.account`).

- Suggestions : recette 706 ; charge selon la catégorie (logiciels 6135, matériel 6063, téléphone 626, déplacements 6251, repas 6257, honoraires 6226, banque 627, assurance 616, marketing 623, fournitures 6064, sous-traitance 611, formation 6185, loyer 6132, autres 628) ; immobilisation 2183 (mobilier 2184) avec TVA en 44562 ; compte courant 455 ; capital reçu 1013, titres achetés 261 ; prêt 164 ; placement 508 ; virement entre ses comptes 580 ; TVA payée 44551 ; CFE 63511 ; autre impôt 444 ; URSSAF 646 (TNS) ou 645 (SAS/SASU) ; rémunération 644 (TNS) ou 641 (SAS/SASU) ; inconnu 471. TVA collectée 44571, déductible 44566.
- Exports : colonne « Compte » dans les lignes du relevé mensuel ; « Comptes (PCG) » (totaux débit/crédit par compte) dans le PDF et l'Excel de l'année ; « Écritures bancaires » (chaque écriture) dans l'Excel.
- FEC (`/api/export/fec?year=`, `src/lib/export/fec.ts`) : format de l'article A. 47 A-1 du LPF, 18 champs, séparateur `|`, ISO 8859-15, dates AAAAMMJJ, montants à virgule, nom `SIRENFECAAAAMMJJ.txt` (SIREN requis). Un seul journal « BQ Banque », une écriture équilibrée par ligne importée, numérotée dans l'ordre des dates. Banque 512 (plusieurs comptes Qonto : 5121 principal, 5122… les autres). Période : l'année civile, ou depuis le début d'activité quand l'année clôt un premier exercice long. Un mois seul (`&month=`, dans le ZIP du mois) : même format, numéros de l'exercice, nom `SIRENFECAAAA1231_MM.txt` (suffixe des FEC découpés par mois, BOI-CF-IOR-60-40-20).
- Numérotation : les écritures sont numérotées sur tout l'exercice, un FEC mensuel garde ses numéros de l'année (BQ000012 en novembre reste BQ000012 dans le FEC annuel), tant que les mois précédents ne sont pas réimportés. La pièce (PieceRef) est le numéro d'écriture ; la référence bancaire passe dans le libellé.
- Encodage ISO 8859-15 (le fichier « ANSI » que demande Sage ; autorisé par l'article A. 47 A-1). Paramètre « Longueur des comptes (FEC) » : comptes complétés par des zéros à droite (706 → 706000), dans le FEC et le CSV seulement.
- « Export ZIP » (`/api/export/month?…&format=zip`, `src/lib/export/month-zip.ts`, bouton principal de l'étape Clôturer quand le mois a des lignes importées, « Export PDF » à côté) : `FEC.txt` et `pieces_jointes/` (disposition de l'import FEC avec pièces jointes d'EBP V24+), un fichier par justificatif nommé numéro d'écriture + nom Qonto nettoyé (`BQ000012_Facture-Figma-novembre.pdf`, `BQ000012_2_photo.jpg` ; ASCII, 50 caractères au plus), le PDF du mois indiquant l'écriture de chaque justificatif (colonne « Écriture » et légende des annexes), `ecritures.csv` (mêmes écritures : `Date;Journal;Compte;Compte_Auxiliaire;Numero_Piece;Libelle;Debit;Credit;Fichier_Justificatif;Statut_Justificatif`, « ; », JJ/MM/AAAA, virgule, UTF-8 avec BOM) et le PDF du mois tel quel (justificatifs ajoutés à la fin si la case est cochée, comme « Export PDF »). Le ZIP ajoute aussi le relevé bancaire officiel Qonto du mois (`GET /v2/statements`, `src/lib/bank/receipts.ts` `monthStatements`) dans `pieces_jointes/BQ_AAAA-MM_RELEVE.pdf` (compte principal ; les autres comptes : `BQ_AAAA-MM_RELEVE_<compte>.pdf`), gardé sur disque dans `statements/` à côté des justificatifs. Les écritures sans justificatif pointent vers le relevé de leur compte dans le CSV (statut « … (relevé) »). Pas de relevé pour le mois en cours ni sans clé Qonto ; un refus d'accès (403) ou une erreur n'empêche pas le ZIP et le statut le dit. Le PDF du mois ajoute aussi ce relevé après les justificatifs quand la case « Joindre les justificatifs Qonto » est cochée (légende « Relevé bancaire Qonto · Novembre 2026 · 1/2 », une ligne dans l'introduction ; rien de plus pour le mois en cours). Non testé sur un vrai compte Qonto.
- Limites : c'est un journal de banque tenu en trésorerie, pas une comptabilité complète (pas de factures non payées, de paie, d'amortissements, d'à-nouveaux ni de clôture). Les mois saisis à la main, sans lignes importées, n'y sont pas : la carte d'export les liste. Une aide pour l'expert-comptable, pas un FEC à remettre tel quel à l'administration.

## Journal des modifications

Chaque enregistrement ou suppression d'un mois écrit une ligne dans la table `entry_changes` (`src/lib/changelog.ts`, `GET /api/changes`) : les champs et la note qui ont changé (avant → après), les paramètres de calcul qui ont changé depuis le dernier enregistrement du mois (taux de TVA, taux et plancher URSSAF, taux et plafond d'IS, CFE), et les virements du mois avant et après. Un enregistrement qui ne change rien n'est pas journalisé. À la création ou à la suppression, seuls les champs remplis sont listés. La page du mois montre le journal du mois choisi ou de tous les mois. Le journal commence avec la version qui l'a ajouté.

## Contrôle de l'installation

En haut de la page de planification, d'après `GET /api/status` (derrière la connexion ; `/api/health` reste la simple sonde de vie pour Docker). Logique dans `src/lib/server/health.ts`. Points vérifiés : sauvegardes quotidiennes (activées, une copie d'aujourd'hui ou d'hier, pas d'échec depuis la dernière réussite), dossier de la base accessible en écriture et clé de chiffrement gardée hors du dossier de données, `APP_PASSWORD` (assez long) et `SESSION_SECRET` définis, clés Qonto (une lecture réelle de `/v2/organization`), chaque poche reliée à un sous-compte Qonto existant, les paramètres que seul l'utilisateur connaît (jour d'échéance de la CA3, capital social, solde d'ouverture du CCA, soldes d'ouverture des poches), le bénéfice projeté de l'année, les mois terminés non enregistrés, et les mois enregistrés avec d'anciens paramètres de calcul. Un paramètre encore à sa valeur par défaut affiche « à vérifier » jusqu'à ce qu'il soit changé ou confirmé (« C'est correct », gardé dans `settings.healthConfirmed`).

## Lignes importées gardées avec le mois

Quand un import est appliqué et le mois enregistré, ses lignes bancaires, le choix fait sur chacune (recette / charge / exclue, taux de TVA, catégorie, équipement) et les champs qu'il a remplis sont gardés avec le mois (`entries.lines_json`, chargés à la demande par `GET /api/entries/lines`). La page du mois propose alors « Revoir les N lignes importées » : l'écran d'import s'ouvre sur ces lignes avec les choix enregistrés, chaque ligne peut être changée, et appliquer recalcule les chiffres du mois (enregistrez pour garder). « Repartir des suggestions » efface les choix et reprend les suggestions de Ventil ; importer à nouveau (API ou CSV) remplace les lignes. Un mois saisi à la main ou enregistré avant cette fonction n'a pas de lignes tant qu'il n'est pas réimporté. Enregistrer un mois sans nouvel import garde ses lignes.

Pour le mois en cours, l'import Qonto lit les transactions jusqu'à aujourd'hui (Qonto refuse les dates futures) et indique jusqu'à quelle date le mois est couvert ; il suffit de réimporter au début du mois suivant pour avoir le mois complet.

Quand l'import contient les lignes du compte principal (le compte marqué principal chez Qonto, un fichier d'un seul compte, ou un compte nommé « principal »), il peut aussi relever les vrais virements du compte principal vers les poches et les impôts payés depuis ce compte (option cochée par défaut). La trésorerie du compte principal suit alors ces mouvements réels au lieu des provisions prévues ; les soldes attendus des poches restent calculés sur le prévu (voir [MATH.md](MATH.md)).
