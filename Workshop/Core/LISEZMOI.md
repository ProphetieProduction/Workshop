# Entrée au catalogue (tronc, lot 5a)

`entree_catalogue.py` est la bibliothèque commune d'un article : brouillon, historique, entrée, validation. Bibliothèque standard seulement. Elle tourne avec le Python d'Unreal 5.9 (3.11.8) et avec le Python 3.12 du venv Qwen. Elle ne connaît aucun type en dur : un type se branche par `declarer(...)`. CrazyThreads déclare le type `vetement`. Le test du tronc déclare un faux type `essai_voix` pour préparer VoiceForge sans le toucher. Le source du tronc ne contient ni `vetement` ni `voix`.

Les listes (emplacements, états, statuts, rayons, genres) sont lues sur le module du vérificateur passé à `declarer`. Pour un vêtement : `Catalog/Characters/Wardrobe/verifier_vetement.py`.

## Où vont les fichiers

`racine()` suit `catalogue.js` : `GROK_CATALOGUE` s'il est non vide, sinon `<GROK_DONNEES>/catalogue`, sinon `<moteur>/Catalogue`. Une chaîne vide compte comme absente. Les archives sont `<parent de la racine>\Archives\Catalogue`.

Un brouillon vit dans `<racine>\.brouillons\<cible résolue>\`. `listerArticles` et le tri sautent les dossiers qui commencent par un point. Cible d'un vêtement : `Garde-robe/Vetements/{id}`. Entrer verse l'essai gardé (ou le plus récent) dans l'article à sa place définitive, statut `a-valider`. L'ancienne `fiche.json` est copiée à côté en `fiche.AAAA-MM-JJ_HHMMSS.json` avant réécriture (suffixe `_2`, `_3` si la même seconde revient). `version_retenue` ne change pas à l'entrée. Le brouillon reste, invisible. Rien n'est supprimé, sauf le repli d'une écriture ratée (dossier `.en-cours-`, `.final-tmp`, essai vide créé par l'appel).

Valider (Steve) met `retenu`, `version_retenue`, et copie la version dans `Final\`. Un ancien `Final\` est renommé `Final.AAAA-MM-JJ_HHMMSS`. Retirer le oui remet `a-valider`, vide `version_retenue`, et renomme `Final\` de la même façon. Si la fiche ne s'écrit pas après ce renommage, `Final\` est remis.

Chaque geste qui écrit ajoute une ligne d'historique : date ISO à la seconde, geste, `par` (Steve si l'origine est `page` ou `tri`, sinon `ENTREE_QUI` ou `bot`), origine, note. Une lecture ne réécrit pas la fiche. `valider` et `retirer_oui` sont à Steve seul : origine `page` ou `tri`, ou la commande avec `--ordre-de-steve`. Sans cela : `valider et retirer le oui sont à Steve seul : --ordre-de-steve requis`, et rien n'est écrit. L'ordre est recopié dans la ligne (`ordre`).

## Produire un vêtement, de bout en bout

Depuis la racine du dépôt. Le Python d'Unreal :

```
$py = "C:\Program Files\Epic Games\UE_5.9\Engine\Binaries\ThirdParty\Python3\Win64\python.exe"
$cli = "Tools\Characters\CrazyThreads\crazythreads.py"
```

Essai sans toucher au vrai Catalogue (le dossier `catalogue` a un parent privé, pour que les archives restent à côté) :

```
$base = Join-Path $env:TEMP "lot5a-main"
New-Item -ItemType Directory -Force -Path (Join-Path $base "catalogue") | Out-Null
$env:GROK_CATALOGUE = Join-Path $base "catalogue"
$env:CT_SANS_SEGFORMER = "1"
$env:PYTHONDONTWRITEBYTECODE = "1"
```

`CT_SANS_SEGFORMER=1` force le repli par régions de couleur. Sans cette variable, la détection passe par SegFormer (local, gratuit, Python de ComfyUI, licence NVIDIA non commerciale). Ne pas lancer `segmenter.py photo.jpg` : ce mode écrit des PNG à côté de la photo.

Créer les brouillons depuis la photo (un par pièce). L'entrée est un objet JSON sur l'entrée standard :

```
@'
{"type":"vetement","nom":"tenue","entrees":{"photo":"C:\\path\\to\\Grok_Engine\\Tools\\Characters\\CrazyThreads\\essai-lot5a\\tshirt_boxer_reference.jpg"}}
'@ | & $py -B -X utf8 $cli creer --json --origine cli --entree -
```

Description seule (pas de découpe) :

```
@'
{"type":"vetement","nom":"chaussettes blanches","entrees":{"description":"chaussettes blanches"}}
'@ | & $py -B -X utf8 $cli creer --json --origine cli --entree -
```

La réponse donne `crees` (une `ref` par pièce). Ensuite, en remplaçant `REF` :

```
'{"ref":"REF","essai":"v1 - simule 2026-12-12"}' | & $py -B -X utf8 $cli garder --json --entree -
'{"ref":"REF","consignes":""}' | & $py -B -X utf8 $cli refaire --json --entree -
'{"ref":"REF","champs":{"nom":"Boxer gris","emplacement":"SousVetementBas","licence":"maison","tags":["sous-vetement"]},"note":"licence maison"}' | & $py -B -X utf8 $cli corriger --json --entree -
'{"ref":"REF"}' | & $py -B -X utf8 $cli entrer --json --entree -
'{"ref":"REF","raison":"jeté depuis la commande"}' | & $py -B -X utf8 $cli jeter --json --entree -
```

`entrer` refuse tant que la licence manque : `entrée refusée : licence absente`. La même raison sort de :

```
& $py -B -X utf8 Catalog\Characters\Wardrobe\verifier_vetement.py $dossier --json
```

Codes : 0 les deux niveaux, 1 peut entrer mais pas prêt MetaHuman (ou un avertissement), 2 bloquant ou mauvaise commande. Un dossier à la fois. Pas de `--tous`. `--liste` lit `{"articles":[...]}`.

Valider et retirer, Steve seulement (la page et le tri n'ont pas besoin de l'ordre ; la commande oui) :

```
'{"ref":"REF","version":""}' | & $py -B -X utf8 $cli valider --json --origine cli --ordre-de-steve "oui, cette version" --entree -
'{"ref":"REF"}' | & $py -B -X utf8 $cli retirer --json --origine cli --ordre-de-steve "on retire le oui" --entree -
```

Liste des gestes : `& $py -B -X utf8 $cli gestes --json`.

La page : `WORKSHOP_PORT=47842 WORKSHOP_NOIDLE=1` puis `node Tools\Characters\CrazyThreads\serveur.js`. Onglet Brouillons. Le tri, pour un article déjà entré (`fiche.entree_catalogue` vrai) : `POST /api/garder` appelle `valider`, et Annuler ce geste appelle `retirer`. Le bouton KEEP visible ouvre encore la fenêtre de rangement et n'appelle pas `valider`. `noter_statut` n'est pas branché : éliminer va à la Corbeille, à corriger crée une tâche.

Trace : `ENTREE_TRACE` ou `CRAZYTHREADS_TRACE`, une ligne par geste (`heure`, fonction, origine, entrée JSON).

## Ce que le lot 5a ne fait pas

Pas de vêtement 3D. `coque_metahuman` et les pièces amples refusent. Pas de Meshy, pas de Tripo, pas d'Unreal lancé. Les 42 vêtements déjà au catalogue ne sont pas migrés. VoiceForge et SoulForge ne sont pas modifiés.
