# SoulForge : l'accueil du créateur de personnages

Le Workshop ouvre la [fiche de suivi](../../../Workshop/Chantier/LISEZMOI.md) sous `/m/soulforge/`. Le bouton **Continuer dans SoulForge** prépare les fichiers de travail manquants dans le dossier Wannabe sélectionné. Aucun passage dans Cast. Le lien **Cast** garde l’ancien éditeur sous `/m/soulforge/?atelier=1`. Les onglets intégrés transmettent le personnage à Crazy Threads, Perfect Motion et VoiceForge. Les cheveux restent dans l’étape tenue. Sans fiche liée au Classeur, VoiceForge enregistre la voix dans `voix/voix.json` du Wannabe.

Test de sélection et d’isolation depuis la racine avec `node Tools/Characters/SoulForge/test-wannabe.js`.

## Historique des lots
 Lot 1 : brief `BRIEF-LOT1-ACCUEIL.md` (11 déc. 2026). Lot 2 (validation par Steve) : brief `BRIEF-LOT2-VALIDATION.md` (12 déc. 2026). Lot 3 (le corps dans SoulForge) : brief `BRIEF-LOT3-CORPS.md` (12 déc. 2026).
Lot 4 (SoulForge est le gabarit, une seule bibliothèque) : brief `BRIEF-LOT4-GABARIT.md` (12 déc. 2026).
Plan d'ensemble : `Tools/Integrations/MetaHuman/SoulForge/PLAN-CREATEUR-PERSONNAGES.md`.

## Une seule bibliothèque (lot 4)
Décision de Steve (12 déc. 2026) : « SoulForge est le gabarit ». Chaque geste sur un personnage est une fonction de
**`soulforge_lib.py`** (Python, bibliothèque standard) : c'est la seule implémentation, et la seule chose qui écrit dans le dossier
d'un personnage. **`soulforge.py`** est sa ligne de commande (une sous-commande par geste). **`module.js`** n'est qu'un tuyau : chaque
route lance `soulforge.py <geste> --json --origine page --entree -` avec le Python d'Unreal, lui passe la requête sur l'entrée standard et
renvoie sa sortie JSON telle quelle (avec son code HTTP). La page et le bot passent donc par les mêmes fonctions et obtiennent le même
résultat (test-lot4.js le prouve, trace à l'appui). Les règles vérifiables restent dans `Catalog/Characters/verifier_personnage.py`
(le juge), que la bibliothèque importe ; le jugement reste dans `Catalog/Characters/STANDARD-PERSONNAGE.md`.

La table des gestes (`GESTES` dans la bibliothèque ; `soulforge.py gestes` l'imprime ; le module y lit ses routes) :

| Fonction | Sous-commande | Route HTTP | Écrit | Page |
|---|---|---|---|---|
| lister_personnages | liste | GET personnages | non | oui |
| etat_personnage | etat <Prénom> | GET etat | non (*) | oui |
| etape_suivante | suivante <Prénom> (ou etape-suivante) | GET suivante | non | oui |
| creer_personnage | creer <Prénom> | POST nouveau | oui | oui |
| lire_fiche / enregistrer_fiche | fiche <Prénom> [--ecrire] | GET / POST fiche | POST | oui |
| lire_stats / enregistrer_stats | stats <Prénom> [--ecrire] | GET / POST stats | POST | oui |
| preuves | preuves <Prénom> <étape> | GET preuves | non (*) | oui |
| valider / retirer_oui | valider / retirer <Prénom> <étape> | POST valider / retirer | oui | oui |
| ouvrir_corps | ouvrir <Prénom> | POST ouvrir | non (lance Unreal) | oui |
| suivi_corps | suivi <Prénom> | GET suivi | non | oui |
| structure | structure | GET structure | non | non |

(*) peut retirer le oui du corps quand corps.json est plus récent que lui (lot 3).
Réponses : celles des lots 1 à 3, plus `ok: true` ; un refus est `{ ok: false, erreur, code, vars, statut }` (même objet par l'API et par la
ligne de commande ; codes de sortie : 0 fait, 1 refusé, 2 mauvaise commande).

### Pour le bot : les commandes complètes
Depuis la racine du dépôt, avec le Python d'Unreal 5.9 (« python » seul est le faux Python du Microsoft Store ; le Python 3.12 de
`Tools\Integrations\Qwen3-TTS\.venv\Scripts\python.exe` marche aussi) :
```
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py gestes
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py creer Essai --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py etat Essai --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py etape-suivante Essai --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py fiche Essai --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py fiche Essai --ecrire --version <version lue> --texte-fichier fiche-corrigee.md --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py stats Essai --ecrire --version <version lue> --donnees-fichier stats.json --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py valider Essai stats --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py retirer Essai stats --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py preuves Essai corps --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py ouvrir Essai --json
"C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe" -X utf8 Tools\Characters\SoulForge\soulforge.py structure --json
```
`--entree <fichier.json>` (ou `-` pour l'entrée standard) donne les mêmes champs que l'API (prenom, etape, version, texte, donnees).
La version d'une fiche ou des stats est celle que rend la lecture (`fiche`, `stats`) : un fichier changé entre-temps est refusé (409).

## Ce que voit Steve
- **Choisis ton personnage** : une carte par personnage, avec son visage (`references/visage.png`, sinon une silhouette), son prénom et une
  barre de progression en huit segments (vert fait, bleu valide, orange à faire, gris plus tard). Les cartes s'affichent tout de suite ;
  chaque barre se remplit quand le vérificateur a répondu (environ 10 s, puis en cache tant que le dossier ne change pas).
- **Un clic sur une carte** : grand visage, prénom, et les huit étapes dans l'ordre : fiche, stats, références, corps, visage et coiffure,
  tenue, animations, voix. Chaque étape dit en une ligne ce qui manque, ou « attend ton oui ». Échap ou « ← Tous les personnages » pour revenir.
- **Un clic sur une étape** (lot 2) l'ouvre (adresse `#Prénom/étape`), avec « ← Les étapes » pour revenir :
  - **Fiche** : fiche.md section par section ; chaque champ « - Clé : valeur » se corrige sur place ; ★ = champ obligatoire (section 3.2
    du standard, classe donnée par la bibliothèque d'après les listes du vérificateur) ; un obligatoire vide ou « à définir » est surligné en orange et
    repris en puces en haut (un clic y mène). L'en-tête est replié ; le texte libre (tableaux, notes) reste modifiable tel quel.
  - **Stats** : race, éveil, attributs (avec leur « pourquoi »), valeurs dérivées, compétences (ajouter, enlever), le reste en clair.
  - Fiche et stats : une barre « Enregistrer » apparaît dès un changement (Ctrl+S aussi). Enregistrer copie d'abord l'ancien fichier à
    côté (`fiche.AAAA-MM-JJ_HHMMSS.md`, `stats.AAAA-MM-JJ_HHMMSS.json`) ; rien ne s'efface. Le format ne change pas (mêmes lignes, mêmes
    fins de ligne ; stats en JSON indenté de 2). Un champ vidé reste vide : la page n'écrit jamais « à définir » et n'invente aucun texte.
  - **Preuves** : références = toutes les images de references/ ; corps = corps/MetaHuman/corps.json, ses images de contrôle et
    references/pose.png ; visage et coiffure = references/visage.png et la coiffure de tenue.json ; tenue = tenue.json ; animations =
    la vidéo `apercus.video` et ses `apercus.images`. Un clic sur une image l'agrandit.
  - **Je valide** (étape valide seulement) écrit dans statut.json `valide=true, par=Steve, date` ; **Retirer mon oui** (étape faite)
    remet `valide=false, par=null, date=null`. Les autres champs (note) restent ; une copie `statut.AAAA-MM-JJ_HHMMSS.json` est gardée.
    Le segment de l'étape devient vert sur la carte.
- **Nouveau** (la carte orange) : une petite fenêtre demande le prénom, puis la carte apparaît.
- **Continuer** (lot 4), sur chaque carte et dans la vue d'un personnage : ouvre la prochaine étape à faire (GET suivante :
  `etape_suivante`, la première étape de l'ordre de la page qui n'est pas faite ; la voix ne compte pas). Tout est fait : la page le dit.
- **Les dossiers de l'ancienne organisation** (lot 4) : sous la liste, discrètement, « N dossiers de l’ancienne organisation ne sont pas
  encore au standard : ils ne sont pas dans la liste », avec leurs noms en liste repliée, sans bouton. Ce sont les dossiers directs de
  `Catalog/Characters/` qui ont un `fiche.json` sans `statut.json` ni `fiche.md` (aujourd'hui 17, venus de Humains). Ils ne sont jamais
  ouverts, déplacés ni écrits ; un prénom qui porte leur nom est refusé (`prenomExiste`).

## Le corps dans SoulForge (lot 3)
- **Ouvrir dans SoulForge** (en tête de l'étape corps) lance Unreal 5.9 sur le personnage, sans fenêtre de console : `lancer.ps1 -PasserLaMain`
  avec `Tools/Integrations/MetaHuman/Personnages/sf_corps_dossier.py`. La page dit « Unreal s'ouvre, ça prend une minute », puis « SoulForge est ouvert ».
  Refusé (en français et en anglais, code pour la langue de la page) si `corps/MetaHuman/corps.json` manque ou ne nomme pas d'asset
  (`corpsAbsent`, `corpsIllisible`), si l'asset `asset_unreal` n'existe pas dans le projet SoulForge (`assetAbsent`), si un UnrealEditor tourne
  déjà (`unrealDejaOuvert`, un seul à la fois) ou s'il est en train de s'ouvrir (`lancementEnCours`, 90 s).
- **Dans Unreal**, le personnage s'ouvre en **mode dossier** : son asset (celui de corps.json) n'est jamais renommé, le champ du nom est en lecture
  seule, et le bouton devient **« Enregistrer pour <Prénom> »**. Avant de passer la main, le corps est **approché** d'après `references/pose.png` :
  largeurs d'épaules, de taille et de hanches rapportées à la hauteur (`corps_silhouette.py`), comparées à la même analyse sur une capture du corps
  ouvert (en pied, de face, salle cachée, vêtu le temps de la capture de la tenue par défaut, comme les photos de référence). Les mesures estimées
  (Across Shoulder, Waist, Hip) sont comparées au corps actuel et aux préréglages MetaHuman du même sexe ; le plus proche sert de point de départ.
  Une différence de moins de 15 % (la précision mesurée sur un corps connu) ne change rien. La taille vient de la fiche (« - Taille : 172 cm » ou
  « 1,72 m ») si elle y est écrite, sinon elle reste celle du corps. Le bandeau de SoulForge dit ce qui est « estimé ». Si la photo ne se lit pas,
  ou si elle diffère trop du corps (vêtements amples, pose), le corps reste tel quel et le bandeau le dit. `pose_cote.png` n'est pas mesurée
  (vue de trois quarts). Un corps fixe (préréglage non paramétrique) n'est pas modifié.
- **Enregistrer pour <Prénom>** enregistre le MetaHuman (mise à jour complète du corps), garde l'ancien `corps.json` à côté sous un nom daté
  (`corps.AAAA-MM-JJ_HHMMSS.json`), écrit le nouveau (mêmes champs, plus `mesures`, `parametrique`, `preset`, `date`, note « ajusté par Steve
  dans SoulForge ») et une image de contrôle en pied, de face, sur fond uni : `corps/MetaHuman/controle.png` (l'ancienne gardée à côté,
  `controle.AAAA-MM-JJ_HHMMSS.png`). Rien ne va dans `Catalog/Characters/Crowd/Humans`. Unreal ne touche jamais `statut.json`.
- **La page suit le dossier** (toutes les 3 s tant que l'étape corps est ouverte) et se rafraîchit dès que corps.json ou controle.png change :
  `pose.png` et `controle.png` côte à côte (le contrôle recadré en portrait ; un clic l'agrandit entier), les mesures de corps.json, les champs
  du corps, le nombre d'anciennes versions, et « Je valide » comme au lot 2.
- **Un corps ré-enregistré perd ton oui.** Quand Steve valide le corps, statut.json garde l'instant exact du clic (`vu_le`, en plus de `date`).
  Dès que la page voit un `corps.json` plus récent que ce oui, **la bibliothèque** (pas Unreal) remet la section corps de statut.json à
  `valide=false, par=null, date=null` (copie datée `statut.AAAA-MM-JJ_HHMMSS.json` d'abord) et la page le dit : Steve revalide ce qu'il a vu.
  Un oui d'avant le lot 3 (sans `vu_le`) est comparé au jour près.
- **Fermer Unreal sans enregistrer** : en mode dossier, SoulForge n'enregistre plus l'asset en silence à la fermeture (corps.json ne dirait plus
  la vérité) ; Unreal demande. Pour garder un réglage, « Enregistrer pour <Prénom> » d'abord.
- Après une mise à jour du module, **redémarrer le serveur du Workshop** (48000) pour voir le bouton.

## Règles des étapes
- fiche, stats, références, corps, tenue, animations : **à faire** si la section n'est pas valide ; **valide** (attend ton oui) si elle est
  valide mais pas validée par Steve ; **fait** si `statut.json` dit validée par Steve.
- visage et coiffure : section `visage` du vérificateur (lot 2) : valide si `references/visage.png` existe et si `tenue.json` a une
  coiffure (`coiffure.nom`, `lien` ou `garde_robe`). Elle compte pour « validé » comme les autres. Un statut.json sans section visage
  se lit comme non validée ; « Je valide » l'ajoute.
- voix : toujours sautée (« plus tard ») dans ce lot.

## Données (une source par fait)
- Personnages : `Catalog/Characters/<Prénom>/` qui contient `statut.json` ou `fiche.md` (standard : `Catalog/Characters/STANDARD-PERSONNAGE.md`).
  Ignorés : Base, Humains, Races, Robots, Animaux, References diverses, et tout dossier qui commence par `_` ou un point. Les dossiers
  avec un `fiche.json` seul sont les « anciens » (signalés, jamais ouverts).
- État : le vérificateur `Catalog/Characters/verifier_personnage.py`, appelé par la bibliothèque dans son processus (sa sortie --json
  telle quelle) ; toujours celui du dépôt, même sur une copie d'essai. Le module garde les réponses des lectures en cache tant que le
  dossier du personnage ne bouge pas, et vide ce cache à chaque geste qui écrit.
- Structure d'un personnage : `FICHIERS_REQUIS` et `DOSSIERS_CREES` du vérificateur ; `soulforge.py structure` la décrit en JSON.
- Images : `/api/visionneuse/fichier?chemin=<chemin relatif à la racine de la visionneuse>`.
- Le module ne lit ni le Classeur ni le noyau.

## Nouveau (creer_personnage)
Le prénom est nettoyé (espaces autour retirés), puis refusé s'il est vide, s'il contient autre chose que lettres, chiffres ou tiret, s'il
commence par `_`, s'il dépasse 40 caractères, si c'est un nom réservé par Windows, ou si `Catalog/Characters/<Prénom>` existe déjà
(casse ignorée, anciens dossiers compris : `vivian`, `Humains` et `rex` sont refusés). Sinon la bibliothèque **fabrique** le dossier en
code, sans lire aucun modèle : chaque fichier requis a sa fonction (fiche_md, stats_json, statut_json, tenue_json, animations_json,
voix_json, corps_json) et les dossiers créés vides reçoivent un `.gitkeep`. La fiche porte le prénom en première ligne et la ligne
« Gabarit : le code de SoulForge (Tools/Characters/SoulForge/soulforge_lib.py). » ; ses champs sont vérifiés contre les listes du
vérificateur avant chaque création (`controle_gabarit`). Le dossier est d'abord écrit sous un nom caché (`.creation-*`), puis renommé :
jamais une carte à moitié écrite. Un refus porte un code (`prenomExiste`...) que la page écrit dans la langue de l'interface.

## Écritures (la bibliothèque seule)
Nouveau (ci-dessus) ; fiche.md, stats.json et statut.json (lot 2), toujours après une copie datée de l'ancien fichier, et refusées
(409) si le fichier a changé depuis son ouverture ; le retrait du oui du corps (lot 3). Elle refuse de valider une étape qui n'est pas
valide. Hors des dossiers : le fichier d'arguments d'Unreal (dossier temporaire, effacé par lancer.ps1) et l'heure du dernier lancement.

## API (sous `/m/soulforge/api/`)
- `GET personnages` -> `{ personnages: [{ prenom, visage }], anciens: [{ nom, motif }] }` (rapide, sans vérificateur)
- `GET suivante?prenom=` -> `{ prenom, etape, etat, raison, geste, termine: false }` ou `{ prenom, etape: null, termine: true }` (lot 4)
- `GET structure` -> fichiers, dossiers, sections, étapes, champs de la fiche, règles des stats, contenu de départ (lot 4)
- `GET etat?prenom=` -> `{ personnage: { prenom, visage, etapes: [{ cle, etat, problemes }], progression } }` (`etat` : a_faire, valide, fait, sautee)
- `POST nouveau { prenom }` -> `{ prenom }` ; refus en 400 avec la raison dans `erreur` et son code dans `code` (et `vars`)
- `GET fiche?prenom=` -> `{ fiche: { version, sections }, problemes, infos }` ; `POST fiche { prenom, version, texte }` -> `{ copie, version }`
- `GET stats?prenom=` -> `{ stats: { version, donnees }, problemes }` ; `POST stats { prenom, version, donnees }` -> `{ copie, version }`
- `GET preuves?prenom=&etape=` -> `{ preuves }` (images, vidéo, contenu des JSON, et `oui` : le oui de Steve noté dans statut.json)
- `POST valider { prenom, etape }` / `POST retirer { prenom, etape }` -> `{ copie, personnage }` ; refus en 409 (`pasValide`, `dejaValidee`, `pasFaite`) ou 400 (`nonValidable`)
- `POST ouvrir { prenom }` -> `{ lance, pid, arguments, suivi }` (lot 3) ; refus en 409 : `corpsAbsent`, `corpsIllisible`, `assetAbsent`, `unrealDejaOuvert`, `lancementEnCours`
- `GET suivi?prenom=` -> `{ suivi: { corps, controle, unreal } }` (heures de corps.json et controle.png, Unreal ouvert ou non) ; `GET preuves` de l'étape corps
  rend aussi `controle`, `anciennes` et `retrait` (le oui retiré à l'instant, avec sa copie)

## Réglages pour les essais
`SOULFORGE_PERSONNAGES` (dossier des personnages, défaut `Catalog/Characters`), `SOULFORGE_PYTHON` (Python qui lance soulforge.py),
`VISIONNEUSE_RACINE` (racine des images). Prises d'essai de la bibliothèque (lot 4) :
- `SOULFORGE_TRACE=<fichier>` : une ligne par geste (heure, fonction, origine `page` ou `cli`, entrée ; le texte d'une fiche et les données
  des stats y sont réduits à leur taille).
- `SOULFORGE_SANS_UNREAL=<fichier>` : `ouvrir` fait tout sauf démarrer powershell ; il ajoute à ce fichier une ligne JSON (la commande, son
  dossier, le fichier d'arguments et son contenu) et efface le fichier d'arguments ; l'heure du lancement va dans `<fichier>.lancement`
  (l'effacer permet un nouveau lancement sans attendre 90 s).
- `SOULFORGE_UNREAL_OUVERT=oui|non` : remplace la recherche de UnrealEditor.exe par tasklist.
- `SOULFORGE_ESSAI_UNREAL` (lot 3) : passé tel quel dans les arguments (champ `essai`). Une instance d'essai : `accueil/serveur.js` avec `ACCUEIL_ESSAI=1`, `WORKSHOP_PORT` libre et ces
variables pointées sur une copie temporaire ; jamais le serveur de Steve sur 48000.

## Tester
`node Tools/Characters/SoulForge/test-accueil.js` (environ 20 s à une minute : le vérificateur tourne plusieurs fois). Il travaille sur une
copie de `Catalog/Characters` dans un dossier temporaire et vérifie que le vrai dossier ne bouge pas.
`node Tools/Characters/SoulForge/test-lot2.js` (deux à trois minutes) : ordre des étapes, fiche et stats enregistrées avec copie datée et
relues par le vérificateur, Je valide / Retirer mon oui, refus, section visage, sortie texte des sections existantes inchangée.
`node Tools/Characters/SoulForge/test-lot4.js` (cinq à huit minutes, sans Unreal) : la table des gestes contre les routes et la page, Nouveau par
l'API et par la ligne de commande sur deux copies jumelles (même JSON, même arbre, trace page/cli), la même épreuve pour les autres gestes,
le test d'or contre l'ancien modèle archivé, la structure acceptée par le vérificateur, les refus, l'étape suivante, les anciens dossiers,
l'absence de logique dupliquée, l'archive et ses empreintes, le standard réduit, le vrai dépôt intact. Captures du lot 4 : `captures-lot4/`
(accueil avec l'avis des anciens, Nouveau « Essai », Essai-Bot créé par la ligne de commande, Continuer ; `cli.txt` et `trace.txt`).
`node Tools/Characters/SoulForge/test-lot3.js` (une minute, sans Unreal) : refus, arguments du lancement (prises SOULFORGE_SANS_UNREAL et SOULFORGE_UNREAL_OUVERT),
taille et sexe de la fiche, preuve relue après un enregistrement, oui retiré avec copie datée. Test Unreal, au premier plan, un seul Unreal :
`node Tools/Characters/SoulForge/test-lot3-unreal.js prep` (doublon `/Game/Personnages/Essai_Corps/MHC_Essai_Corps` de MHC_Base_Femme), puis `principal`
(instance d'essai sur une copie, Essai, bouton, Unreal, enregistrement comme le clic, vérifications, captures), puis `nettoyage` (supprime le doublon,
lui seul). Captures du lot 3 : `captures-lot3/` (étape corps avec le bouton, fenêtre SoulForge sur Essai, étape après l'enregistrement, mesures).
Captures du lot 2 : `captures-lot2/` (fiche en édition, étape avec preuve et bouton, accueil après une validation, plus stats et liste).
Captures du lot 1 : `captures-lot1/` (accueil, personnage ouvert, fenêtre Nouveau, accueil avec Essai).

## Historique
- Lots 1 à 3 : la logique était dans module.js (Node). Nouveau copiait le dossier modèle `Catalog/Characters/_Modele/` et écrivait le
  prénom dans statut.json et la première ligne de fiche.md ; `champs_fiche.py` classait les champs de la fiche.
- Lot 4 (12 déc. 2026) : la logique passe dans `soulforge_lib.py` ; `champs_fiche.py` est absorbé et supprimé ; `_Modele/` et
  `Archives/Catalogue/Menage-2026-12-13/Personnages-Base/gabarit_personnage.md` sont archivés dans `Archives/Gabarit-personnage/` (empreintes dans son LISEZMOI.md),
  remplacés par le code. Le contenu créé est identique, octet pour octet, à l'ancien `_Modele/`, sauf le prénom et la ligne « Gabarit ».
