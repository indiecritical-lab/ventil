# Plusieurs sociétés

Ventil garde plusieurs sociétés dans une même base. Le sélecteur à côté du logo montre la société courante (logo, nom, structure) ; son menu permet de passer à une autre société ou d'en ajouter une (nom et structure juridique). Le choix est un cookie (`ventil_company`), donc chaque navigateur retient le sien. Code : `src/lib/server/scope.ts` (société courante pour chaque appel à la base), `src/lib/server/request.ts` (cookie → société pour les pages et les routes API), `src/lib/server/company.ts`.

Chaque société a ses propres : paramètres (taux, poches, solde d'ouverture du CCA, réglages de planification, date de début d'activité), mois et lignes importées, virements cochés, journal des modifications, factures, en-tête des PDF (nom, SIREN, adresse, logo, **couleurs des PDF**), clés API Qonto, et, dans le navigateur, ses soldes du contrôle des poches, sa trésorerie de départ pour la prévision, ses brouillons de mois et l'état du rappel. Les justificatifs téléchargés pour le relevé mensuel vont dans `RECEIPTS_DIR` pour la première société et dans `RECEIPTS_DIR/company-<id>` pour les autres.

Les sauvegardes quotidiennes copient toute la base, donc toutes les sociétés. Supprimer une société (en bas de ses paramètres, en tapant son nom pour confirmer) écrit d'abord une sauvegarde ; la dernière société ne peut pas être supprimée.

## Structures juridiques et leurs règles

Chaque société est à l'IS ou à l'IR (voir plus bas). La structure est un paramètre (`legalForm`) qui fait partie de la copie des paramètres de chaque mois. Règles dans `src/lib/legal-forms.ts` ; changer de structure dans les paramètres applique son taux URSSAF, son minimum et son calendrier par défaut (TVA et CFE ne bougent pas). Vérifié en décembre 2026 ; des estimations à faire vérifier par l'expert-comptable.

| | SARL / EURL (gérant TNS) | SAS / SASU (président assimilé salarié) | SCI |
| --- | --- | --- | --- |
| Poche URSSAF | rémunération nette × taux (45 %, 30 % avec l'ACRE) | rémunération nette × taux (80 % par défaut ; préréglages 75 % pour une petite rémunération, 82 % au-delà) | rémunération nette × taux, 0 € sans rémunération (par défaut) |
| Cotisations minimales sans rémunération | oui, depuis le début de l'année (`urssafMinAnnual`) | aucune | aucune (un gérant non rémunéré ne doit rien) |
| Quand l'URSSAF prélève | prélèvements provisionnels le 5 ou le 20, ou chaque trimestre, régularisés l'année suivante | avec la DSN : le 15 du mois qui suit la paie (ou le 15 du mois qui suit le trimestre) | comme un TNS |
| Calendrier | dernier prélèvement saisi répété, régularisation vers septembre N+1 | la poche URSSAF de chaque mois (ou trimestre), sans régularisation | comme un TNS |
| Dividendes (rémunération ou dividendes) | PFU 31,4 % ; au-delà de 10 % du capital + primes + CCA, cotisations TNS au lieu des 18,6 % | PFU 31,4 % seulement (12,8 % + 18,6 %), quel que soit le montant | PFU 31,4 % seulement |
| Valeurs par défaut d'une nouvelle société | celles de Ventil | taux 80 %, pas de minimum, DSN le 15 | TVA 0 %, CFE 0 €, pas de minimum, nouveaux mois à 0 € de rémunération |

Sources : cotisations du président de SAS d'environ 45 % (patronales) + 22 % (salariales) du brut, soit à peu près 80 % du net, sans assurance chômage ni cotisation sans rémunération ([l-expert-comptable.com](https://www.l-expert-comptable.com/a/531828-les-particularites-du-statut-du-dirigeant-de-sas-quels-avantages-et-obligations.html), [service-public F36007](https://entreprendre.service-public.gouv.fr/vosdroits/F36007)) ; PFU de 31,4 % avec 18,6 % de prélèvements sociaux depuis le 1er janvier 2026 (LFSS 2026, [legifiscal](https://www.legifiscal.fr/reperes-fiscaux/flat-tax-pfu-champ-application-taux-applicables-2026.html)) ; gérant de SCI rémunéré en général affilié à la SSI, gérant non rémunéré redevable de rien ([lecoindesentrepreneurs](https://www.lecoindesentrepreneurs.fr/regime-social-gerant-sci/)).

Non modélisé : le prélèvement à la source sur la rémunération du président via la DSN (saisissez la rémunération nette avant prélèvement), la réduction générale (elle ne s'applique pas à un président), et la question de savoir si la règle des 10 % sur les dividendes touche un gérant de SCI.

## IS ou IR

Un paramètre par société (`taxRegime`), choisi à la création et modifiable dans les paramètres. Par défaut : EURL et SCI à l'IR (leur régime par défaut quand elles sont détenues par des personnes physiques), SARL, SAS et SASU à l'IS (une SARL de famille et une SAS/SASU de moins de 5 ans peuvent opter pour l'IR).

À l'IR, il n'y a pas d'IS : le bénéfice s'ajoute au revenu du dirigeant et il est taxé à son taux marginal (`tmi`, réglé dans les paramètres à l'IR), qu'il soit sorti de la société ou non. Ventil le provisionne dans la même troisième poche, appelée « IR & CFE » :

| | bénéfice | cotisations | provision d'impôt |
| --- | --- | --- | --- |
| SARL / EURL à l'IR (TNS) | CA HT − charges HT (équipements amortis) ; la rémunération est un prélèvement, pas une charge | sur le bénéfice : bénéfice × taux / (1 + taux) (le taux porte sur le revenu après cotisations), plancher minimum conservé | (bénéfice − cotisations) × TMI |
| SAS / SASU à l'IR | comme à l'IS : la rémunération et ses cotisations sont des charges | sur la rémunération, comme à l'IS | bénéfice × TMI |
| SCI à l'IR | bénéfice locatif (rémunération déduite s'il y en a une) | sur la rémunération s'il y en a une | bénéfice × (TMI + 17,2 % de prélèvements sociaux sur les revenus fonciers, inchangés par la LFSS 2026) |

Chaque mois est taxé au TMI à taux fixe (pas de seuil comme à l'IS). Le calendrier n'a ni acomptes ni solde d'IS, mais une ligne « impôt sur le revenu N » vers le 25 septembre N+1 (la régularisation), avec le montant projeté de l'année ; les éventuels acomptes du prélèvement à la source partent du compte personnel du dirigeant. Le simulateur rémunération / dividendes est remplacé par une note (pas de dividendes à arbitrer). Les PDF et le fichier Excel disent « IR » au lieu d'« IS » dans les libellés du bénéfice, de l'impôt et de la poche. Ventil suppose un seul associé (tout le bénéfice est à lui) et ignore la CSG déductible et le barème progressif.

## Clés API Qonto

Saisies par société dans *Paramètres › Clés API Qonto* (identifiant, clé secrète, filtre IBAN facultatif). « Enregistrer et tester » les enregistre et lit l'organisation une fois. Elles sont stockées dans `companies.qonto`, chiffrées en AES-256-GCM (`src/lib/server/secret-box.ts`), en plus du chiffrement de toute la base : clé dérivée par HKDF-SHA256 de `VENTIL_ENCRYPTION_KEY`, sinon de `SESSION_SECRET`, sinon d'une clé aléatoire écrite une fois dans `<dossier de données>/.ventil-key` (mode 600). La base et ses sauvegardes ne contiennent jamais la clé. Chaque valeur stockée retient quelle clé l'a chiffrée : ajouter `VENTIL_ENCRYPTION_KEY` plus tard ouvre encore les valeurs chiffrées avec `SESSION_SECRET` (et les rechiffre à la lecture suivante). Si la clé est perdue, les paramètres demandent de ressaisir les clés. La clé secrète ne repart jamais vers le navigateur (le formulaire affiche « enregistrée, laisser vide pour la garder »).

Aucune variable d'environnement n'est lue pour Qonto : les clés se saisissent uniquement dans l'application. Sans clés, l'import propose seulement le fichier CSV et le contrôle des poches se remplit à la main.

Le cache et les délais d'attente Qonto (`src/lib/bank/qonto.ts`) sont propres à chaque société et à chaque clé, donc corriger une mauvaise clé relance tout de suite.

## Compte principal et sous-comptes partagés

- **Solde d'ouverture du compte principal** (Paramètres, par société) : `settings.mainOpening = {amount, month}`, avec un mois `YYYY-MM` ("" = non défini). Le solde attendu du compte principal est ce solde plus le disponible de chaque mois enregistré à partir de ce mois (`mainBalance` dans `src/lib/planning/balances.ts`). La prévision part du solde avant le premier mois prévu (`mainBalanceAtStart`) au lieu d'un montant saisi, et le contrôle des poches affiche une colonne « Compte principal » ; « Aligner sur la banque » change `mainOpening.amount`.
- **Sous-comptes partagés** : `settings.pocketShare` indique, pour chaque poche, la poche dont le sous-compte la contient (préréglages dans `SHARE_PRESETS`, par exemple TVA et IS/CFE ensemble). Une poche qui en accueille d'autres doit s'accueillir elle-même. La page du mois affiche un virement par groupe (montant total, détail dessous), et le contrôle des poches compare le montant attendu du groupe à un seul solde (le compte Qonto de la poche qui le contient, ou une valeur saisie) ; « Aligner sur la banque » ajuste le `pocketOpening` de cette poche.
- Non modélisé : dans le calendrier des échéances, les soldes et les alertes de manque restent par poche, pas par groupe partagé.
- **Trésorerie reportée d'un mois à l'autre** : `cashCarry` / `cashOpeningFor` (`src/lib/planning/balances.ts`). Chaque mois enregistré ouvre avec la trésorerie de fin du mois précédent et ferme après son disponible, en partant de `mainOpening` (ou de 0 au premier mois enregistré s'il n'est pas défini). Quand l'import a lu les vrais virements vers les poches (`mainToPockets`), ils remplacent les virements prévus dans ce calcul (voir [MATH.md](MATH.md)). La page du mois montre le début de mois, le disponible et la fin de mois (avec un avertissement quand un mois précédent n'est pas enregistré) ; l'historique a une colonne « Trésorerie fin » et son résumé montre la trésorerie du compte principal dès qu'un solde d'ouverture est défini.
