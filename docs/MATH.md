# Les calculs des poches

Code : `src/lib/pockets/` (`month.ts` assemble le mois, `urssaf.ts`, `is.ts`, `assets.ts` et `history.ts` le reste), tests : `src/lib/pockets/pockets.test.ts`. Tous les calculs se font en centimes entiers.

Cette page décrit le cas d'une SARL à l'IS avec un gérant TNS, le réglage par défaut. Les autres structures (EURL, SAS, SASU, SCI) et l'IR sont dans [COMPANIES.md](COMPANIES.md).

| Résultat | Formule |
| --- | --- |
| Poche TVA | TVA collectée − TVA déductible. Négative, c'est un crédit de TVA : rien n'est viré ce mois-là, et le crédit ne fait que réduire une déclaration suivante. |
| Poche URSSAF | Rémunération nette × taux de réserve (45 %, environ 30 % la première année avec l'ACRE), jamais en dessous des cotisations minimales depuis le début de l'année (voir plus bas). |
| Poche IS + CFE | IS sur `max(0, CA HT − (charges HT − immobilisations HT) − dotation aux amortissements − rémunération nette − provision URSSAF + dividendes imposables)` + provision CFE |
| Disponible | Encaissements TTC − charges TTC − rémunération nette − les trois virements + mouvements du compte courant d'associé + dividendes reçus + prêt reçu + capital versé + autres entrées − autres sorties |

Les montants se saisissent en TTC ou en HT. TTC → HT : `TTC / (1 + taux)` ; HT → TTC : `HT × (1 + taux)`. Taux de TVA : 20 %, 10 %, 5,5 %, 0 %. Les charges peuvent avoir leur propre taux de TVA chaque mois (par défaut, celui des paramètres).

« Prêt reçu » (compte 164) et « Capital versé » (compte 1013) sont de l'argent qui entre sans être une recette : pas de TVA, pas de bénéfice, seulement le disponible. « Autres entrées / sorties » couvre le reste (placement, subvention, et côté sorties les remboursements d'emprunt ou le capital souscrit dans une autre société). Il ne change que le disponible.

## Dividendes reçus et régime mère-fille

Les dividendes qu'une société reçoit d'une filiale (compte 761) ne sont pas une recette : jamais de TVA. Ils entrent dans le disponible et, à l'IS, dans le bénéfice :

- Sans le régime mère-fille, tout le dividende s'ajoute à la base d'IS.
- Avec le régime mère-fille (paramètre par société, désactivé par défaut, visible seulement à l'IS), seule la quote-part de frais et charges s'y ajoute : 5 % du dividende, ou 1 % dans un groupe en intégration fiscale (CGI art. 216). Elle est taxée aux taux habituels (15 % puis 25 %), soit 0,75 % à 1,25 % du dividende.
- Conditions (CGI art. 145, BOI-IS-BASE-10-10-10) : société mère à l'IS, au moins 5 % du capital de la filiale, titres conservés deux ans (un dividende reçu avant reste exonéré si les titres sont gardés deux ans). L'option est annuelle, sur le tableau 2058-A. En 2026, un amendement du Sénat qui portait la quote-part à 10 % / 5 % a été rejeté ([Amdt I-1448](https://www.senat.fr/enseance/2025-2026/138/Amdt_I-1448.html)).
- Non modélisé : les crédits d'impôt étrangers, la condition de détention non respectée (reprise de l'exonération), le dividende reçu par une société à l'IR (compté en entier au TMI). À vérifier avec l'expert-comptable.

L'import Qonto propose « Dividendes reçus » pour une entrée qui parle de dividende, « Prêt reçu » pour une entrée de financement qui parle de prêt ou d'emprunt, « Capital versé » pour une qui parle de capital. Le graphique du mois découpe les entrées par source (clients, apport en CCA, dividendes, prêt, capital, autres, pris sur la trésorerie) et n'affiche que celles qui ne sont pas nulles. Le relevé mensuel PDF garde sa mise en page : dividendes, prêt et capital y restent dans la ligne « Autres entrées ».

« Ne rien provisionner pour l'URSSAF ce mois » met la poche URSSAF à 0 pour un mois particulier (un premier prélèvement tardif, par exemple). Les cotisations sur la rémunération réduisent quand même la base d'IS, et le plancher des cotisations minimales se rattrape les mois suivants.

## Exemple par défaut (12 000 € TTC encaissés, 2 400 € TTC de charges, 3 500 € de rémunération nette)

TVA 1 600 € · URSSAF 1 575 € · IS 438,75 € + CFE 100 € = 538,75 € · Disponible 2 386,25 €.

## Le seuil de l'IS : une hypothèse

**C'est une estimation, pas un conseil fiscal.** L'IS applique le taux réduit PME (15 %) aux 42 500 premiers euros de bénéfice de l'année et le taux normal (25 %) au-delà (taux et seuil sont des paramètres). Ventil l'applique au fil des mois : la base d'IS de chaque mois est taxée à 15 % jusqu'à ce que la somme des bases des mois enregistrés de l'année civile (les mois précédents uniquement) dépasse le seuil, puis à 25 %. Un mois en perte ne doit pas d'IS et réduit le cumul de l'année. Le vrai IS se calcule une fois, sur le résultat comptable annuel, et le taux réduit a des conditions (CA inférieur à 10 M€, capital entièrement libéré et détenu à 75 % au moins par des personnes physiques).

Modifier ou supprimer un mois recalcule les mois suivants de la même année. Chaque mois enregistré garde une copie des paramètres avec lesquels il a été calculé.

## Sauter l'IS d'un mois

Un mois où la trésorerie est serrée, la case « Ne rien provisionner pour l'IS ce mois » (`skipIs`, à côté de « IS / CFE payé ») met 0 € d'IS dans la poche IS & CFE. Rien d'autre ne change : la base d'IS, le seuil du taux réduit, la CFE et la TVA restent les mêmes, l'impôt reste dû. Le montant sauté (`isSkipped`) est rattrapé à parts égales par les mois suivants (`isCatchUp`, ajouté à la poche) :

```
fin du rattrapage   = dernier mois de l'exercice du mois sauté (décembre, ou décembre de firstExerciseEnd pour un premier exercice long),
                      ou avril de l'année suivante si le mois sauté est le dernier de l'exercice (solde d'IS le 15 mai)
part d'un mois sauté = montant × mois écoulés depuis le mois sauté / nombre de mois jusqu'à la fin du rattrapage
rattrapage du mois  = max(0, somme des parts à fin de mois − ce que les mois enregistrés ont déjà rattrapé)
```

Exemple : IS sauté en décembre 2026, premier exercice clos le 31 décembre 2027 : rattrapage d'un douzième par mois de janvier à décembre 2027. Un second mois sauté ne rattrape rien ; sa part passe aux mois suivants. Le contrôle des poches suit les virements réels, et le calendrier estime les mois non saisis avec l'IS dû (pas la poche réduite) plus le rattrapage restant. Au régime de l'IR, la même case saute la provision d'IR (exercice = année civile).

## Les cotisations minimales URSSAF

Un gérant majoritaire est TNS à la Sécurité sociale des indépendants et doit des cotisations minimales même sans rémunération. Paramètre : **minimum annuel** (`urssafMinAnnual`, **1 255 €** par défaut pour 2026 ; 0 le désactive).

Le plancher est **absorbé, pas ajouté**, et comparé **depuis le début de l'année** (année civile, mois enregistrés uniquement) :

```
réserve sur la paie   = rémunération nette × taux de réserve
minimum à date        = minimum annuel × (mois enregistrés plus tôt dans l'année + 1) / 12
complément            = max(0, minimum à date − URSSAF déjà mise de côté cette année − réserve sur la paie)
poche URSSAF          = réserve sur la paie + complément   (= max(réserve, minimum à date − déjà mis de côté))
```

Un mois avec une rémunération normale ne doit donc rien de plus. Un mois sans rémunération met de côté 1/12 du minimum, sauf si les mois précédents ont déjà dépassé le minimum à date. Douze mois sans rémunération font exactement le minimum annuel. Les mois comptent à partir du premier mois enregistré de l'année : une société créée en cours d'année ne paie pas pour les mois où elle n'existait pas. Le complément fait partie de la provision URSSAF, donc il réduit aussi la base d'IS. La carte URSSAF affiche un badge « Minimum appliqué » et le détail (paie + complément) quand c'est le plancher qui fixe le montant.

Pourquoi depuis le début de l'année plutôt que `max(paie × taux, minimum / 12)` chaque mois : le minimum est un montant annuel calculé sur le revenu de l'année, donc un mois bien payé couvre réellement un mois sans paie plus tard.

### Montant par défaut (2026, hors deux premières années d'activité)

| Cotisation | Assiette minimale | Taux | Montant |
| --- | --- | --- | --- |
| Indemnités journalières | 40 % du PASS (19 224 €) | 0,50 % | 96 € |
| Retraite de base | 450 × SMIC horaire (5 409 €) | 17,87 % | 967 € |
| Invalidité-décès | 11,5 % du PASS (5 527 €) | 1,30 % | 72 € |
| Formation professionnelle (commerçant / libéral non réglementé) | 1 PASS (48 060 €) | 0,25 % | 120 € |
| **Total** | | | **1 255 €** |

Les artisans paient 0,29 % de formation professionnelle (139 €, total 1 274 €). Il n'y a pas de minimum pour la maladie-maternité, les allocations familiales ni la CSG-CRDS en dehors de la période de début d'activité.

Sources : [Bpifrance Création, cotisations minimales](https://bpifrance-creation.fr/boiteaoutils/cotisations-minimales-dues-travailleurs-independants) (assiettes et montants minimaux) et [service-public.fr F23890](https://entreprendre.service-public.gouv.fr/vosdroits/F23890) (PASS 2026 = 48 060 €, taux, formation professionnelle ; page consultée le 8 octobre 2026).

**À vérifier avec l'expert-comptable.** Les deux premières années, l'URSSAF appelle des montants provisionnels forfaitaires (2026 : maladie 96 €, retraite de base 1 631 €, complémentaire 740 €, invalidité-décès 119 €, CSG-CRDS 886 €) puis les régularise sur le revenu réel ; l'ACRE peut réduire les cotisations ; le PASS et le SMIC changent chaque 1er janvier, il faut donc mettre la valeur par défaut à jour chaque année.

## Immobilisations et amortissements

Un équipement durable de plus de **500 € HT pièce** (ordinateur, mobilier, véhicule…) est normalement une immobilisation : son prix s'amortit sur sa durée d'utilisation au lieu d'être déduit le mois de l'achat. En dessous, la tolérance du [BOFiP BOI-BIC-CHG-20-30-10](https://bofip.impots.gouv.fr/doctrine/BOI-BIC-CHG-20-30-10) permet de le passer en charge d'un coup.

Dans Ventil, les charges d'un mois peuvent lister des équipements « dont immobilisations » (libellé, prix HT, durée de 1 à 10 ans, 3 par défaut) :

- **Poche TVA : inchangée.** L'achat reste dans les charges du mois, donc sa TVA est déduite tout de suite (la TVA sur les immobilisations est récupérable immédiatement).
- **Disponible : inchangé.** L'argent est sorti du compte en entier.
- **Base d'IS :** le prix HT est retiré des charges déductibles du mois, et chaque mois à partir de l'achat déduit `prix HT / (années × 12)` (linéaire, au prorata des mois plutôt que des jours ; les centimes sont répartis pour que les mois fassent exactement le prix). L'amortissement court d'une année sur l'autre.

```
base d'IS = CA HT − (charges HT − immobilisations HT du mois) − dotation du mois − rémunération nette − poche URSSAF
```

Seuls les mois enregistrés déduisent la dotation : un mois jamais enregistré perd sa part, ce qui surestime un peu l'IS (du bon côté). Modifier ou supprimer un mois avec un équipement recalcule tous les mois suivants, toutes années confondues. Durées usuelles : informatique 3 ans, mobilier 10 ans, véhicule 5 ans ; c'est l'expert-comptable qui fixe le vrai plan (et un éventuel amortissement dégressif ou par composants). L'import Qonto propose une case « Immo. » sur les débits de charges de 500 € HT ou plus.

## La réserve de régularisation URSSAF

`cumulate()` donne les cumuls de tous les mois enregistrés, dont `urssafBuffer = poche URSSAF mise de côté − prélèvements URSSAF provisionnels payés`, la somme qui attend la régularisation de l'année suivante.

## L'échéancier URSSAF imposé

Les premières années, l'URSSAF calcule les prélèvements provisionnels sur un revenu passé ; ils peuvent dépasser de loin la réserve sur la paie (exemple : 3 690 € les 5 février, mai et août 2027, 3 809 € le 5 novembre avec 122 € de formation professionnelle, soit 14 879 €, pour une paie de 1 000 € nets par mois). Le paramètre « Suivre l'échéancier envoyé par l'URSSAF » (`urssafImposed` : une année et ses prélèvements par mois, TNS seulement) garde alors la poche URSSAF à flot pour chaque prélèvement :

```
période d'un prélèvement = les mois entre le prélèvement précédent et lui (trimestriel : 3 mois ;
                           le 5 février 2027 → novembre, décembre 2026, janvier 2027 ; le premier a la même longueur que l'écart avec le deuxième)
à réunir                 = le prochain prélèvement et ceux d'avant
déjà mis de côté         = poches URSSAF des mois enregistrés depuis le début de la première période
mois restants            = mois d'ici le prochain prélèvement, celui-ci compris (Décembre et janvier pour le 5 février)
poche URSSAF             = max(réserve sur la paie et minimum, (à réunir − déjà mis de côté) / mois restants)
```

Quand tout est à jour, cela revient à mettre chaque prélèvement de côté à parts égales sur sa période. Un manque (un mois sauté, un mois enregistré avant le paramètre) est réparti sur les mois qui restent avant le prochain prélèvement, plutôt que demandé en entier le mois suivant.

« Mettre de côté à partir de » (`urssafImposed.from`, mis au mois en cours quand on active l'échéancier) coupe les périodes à ce mois : les mois d'avant et ce qu'ils ont versé dans la poche ne comptent pas (ils servaient aux cotisations de l'année précédente). Avec décembre 2026, le prélèvement du 5 février est réparti sur décembre et janvier. Vide : dès le début de la première période.

Le virement d'un mois se fait après sa clôture : un prélèvement est donc financé par les mois d'avant lui. Un manque au dernier mois d'une période passe sur la période suivante. Après le dernier mois de l'année de l'échéancier, la poche revient à la réserve sur la paie.

L'avance au-delà de la réserve sur la paie n'est pas une charge : la base d'IS ne déduit que les cotisations estimées (`urssafOwed` : réserve sur la paie + minimum), et le plancher des cotisations minimales ne compte pas l'avance. L'URSSAF rembourse l'excédent à la régularisation (après la déclaration de revenus de l'année suivante) : la projection de la page Planification compare les cotisations estimées aux prélèvements de l'échéancier et affiche le remboursement attendu. Le calendrier reprend les montants exacts de l'échéancier pour son année. Le paramètre est à désactiver dès que l'URSSAF a recalculé l'échéancier sur la vraie rémunération.

## Les dettes URSSAF

Une somme due à l'URSSAF en plus des prélèvements prévus (un retard, une majoration, une régularisation passée) se saisit dans « Dettes URSSAF à rembourser » (`urssafDebts` : libellé, montant, date d'échéance, nombre de mois pour la mettre de côté, TNS seulement). Elle s'ajoute à la poche URSSAF, en plus de la réserve sur la paie et de l'échéancier :

```
part du mois = max(0, (prochaine dette et celles d'avant − déjà mis de côté pour les dettes) / mois restants avant son échéance)
```

La mise de côté commence N mois avant le mois d'échéance. Une dette due ce mois-ci ou déjà échue est demandée en entier le mois en cours ; un manque est réparti sur les mois qui restent. La part des dettes n'est comptée ni dans l'échéancier imposé ni dans le plancher des cotisations minimales, et elle ne réduit pas la base d'IS : les cotisations concernées ont été déduites quand elles étaient dues. Le calendrier de la page Planification affiche la dette à son échéance (ou aujourd'hui une fois l'échéance passée). Il faut supprimer la dette une fois payée ; le paiement se saisit dans « Prélèvement URSSAF payé » du mois, ce qui le compte aussi, à tort, dans les prélèvements de l'année pour l'estimation de la régularisation.

### Le lissage

Avec « Lisser les dettes avec le prochain prélèvement » (`urssafSmooth`), les dettes dues d'ici le prochain prélèvement de l'échéancier et ce prélèvement sont mis de côté en un même montant chaque mois : `(dettes manquantes + prélèvement manquant) / mois restants avant le prélèvement`, jamais moins que `(dettes dues à une date − déjà mis de côté pour elles) / mois d'ici cette date`, pour que la poche ne soit jamais courte quand une dette est payée. Ce montant paie d'abord les dettes, puis l'échéancier. Exemple : 1 478 € de dette en décembre 2026 et 3 690 € le 5 février, à partir de décembre : 2 584 € en décembre et en janvier.

## Le compte courant d'associé (CCA)

Le CCA ne change jamais les poches. Le mouvement net du mois (apports − remboursements) est de l'argent qui entre ou sort, il s'ajoute donc au disponible, en positif ou en négatif.

- Solde après un mois = solde d'ouverture (paramètre) + tous les apports − tous les remboursements des mois enregistrés jusqu'à lui.
- Le remboursement d'un mois ne peut pas dépasser le solde du début du mois plus l'apport du même mois ; l'application et l'API refusent de l'enregistrer.
- L'import Qonto préremplit les champs CCA à partir des lignes de financement exclues qui parlent d'apport, de CCA ou de compte courant (pas d'« apport en capital »). Cette règle est une supposition.

## La trésorerie du compte principal

Chaque mois enregistré ouvre avec la trésorerie de fin du mois précédent et ferme après son disponible, en partant du solde d'ouverture du compte principal (paramètre `mainOpening`, ou 0 au premier mois enregistré s'il n'est pas défini). Code : `cashCarry` et `cashOpeningFor` dans `src/lib/planning/balances.ts`.

Quand l'import bancaire a pu lire les vrais virements entre le compte principal et les sous-comptes (lignes du compte principal), le mois garde ce montant réel (`mainToPockets` : net envoyé aux poches, plus les impôts et l'URSSAF payés directement depuis le compte principal). La trésorerie du compte principal utilise alors ce montant à la place des trois virements prévus. Les poches, elles, gardent leurs provisions prévues : le contrôle des poches dit toujours ce que chacune devrait contenir.
