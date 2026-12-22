# Trier le catalogue

## Lancer
Double-clic sur le raccourci « Trier le catalogue » du Bureau (ou sur `Lancer.bat`). Le navigateur s'ouvre sur http://127.0.0.1:47831. Un second double-clic ne relance pas de serveur : il rouvre juste la page. Le serveur s'arrête tout seul 2 minutes après la fermeture de la page, ou avec le bouton « Quitter ».

## Utiliser
- Menu en haut à gauche : le Catalogue (seule racine par défaut depuis le 28 nov. 2026), ou taper un chemin libre puis Entrée. Validé ou non se lit dans `fiche.json` (`statut` : `retenu`, `a-valider`, `a-corriger`, `elimine`), jamais dans le dossier.
- Clic sur un dossier de l'arbre : la file devient tous les articles en dessous.
- Le modèle 3D se tourne à la souris. Le menu « Voir » (sous la recherche) choisit les articles montrés : **à trier (pas encore vus : ni gardés, ni déjà « à corriger » avec une note, ni éliminés)**, à corriger, gardés, finitions demandées, tous.
- **✔ GARDER** (flèche droite, ou glisser vers la droite) : met `"statut":"retenu"` dans fiche.json, rien d'autre ne change.
- **🗑 ÉLIMINER** (flèche gauche, ou glisser vers la gauche) : envoie tout le dossier de l'article à la Corbeille Windows. Jamais de suppression définitive.
- **↶ Annuler** (touche Z) : garder = ancien statut remis ; éliminer = restauration automatique depuis la Corbeille.
- Si seul un .fbx existe : message « fbx : ouvrir dans Blender ».
- **Un son se joue tout seul** quand on arrive sur l'article (10 déc. 2026) : on trie des voix sans cliquer ▶.

## Nouveautés (palier 1 du Workshop, 17 nov. 2026)
- **Chercher** (champ en haut à gauche) : nom, id, rayon, tags, contextes, note ; sans accents, tous les mots doivent correspondre. Cherche dans le dossier choisi dans l'arbre (la racine = tout le catalogue).
- **🔧 À CORRIGER** (touche C) : « je n'aime pas, mais je ne l'efface pas ». Une note (« la feuille est trop étroite ») est enregistrée dans `corrections` de la fiche, le statut devient `a-corriger`, l'article apparaît dans la vue « À corriger ». Depuis le 21 nov. 2026, la note part d'abord dans la base des tâches : un souhait de Steve (par le Workshop) pour **le spécialiste des personnages**, via Genie (fusion, note sur sa tâche, nouvelle tâche, ou question à Steve dans le panneau du Workshop, par exemple le projet). Base injoignable : erreur, rien écrit. ↶ / Z annule la fiche (le souhait reste dans la base).
- **Tags** : champ sous le titre, séparés par des virgules, Entrée pour enregistrer (champ `tags` de la fiche).
- **Crédits** (bas du panneau gauche) : lit `Databases/Taches/INVENTAIRE-PERKS.json` (fournisseur, solde, jours avant l'expiration ; orange à 7 jours, rouge à 3). Pour changer un solde, modifier ce fichier.
- Après une mise à jour : « Quitter », puis relancer l'outil (un ancien serveur garde l'ancien code).

## Garder, éliminer, finition, renommer, dictée (17 nov. 2026, suite)
- **✔ GARDER** (flèche droite) ouvre une fenêtre de confirmation : « Où le mettre ? » (par défaut le **Catalogue**), la catégorie (Props, Vehicles, Buildings… ou une nouvelle ; une suggestion est faite selon le rayon). Depuis la fusion du 28 nov. 2026, garder dans le même Catalogue **ne copie jamais** : l'article reçoit `statut: retenu` et, si une autre catégorie est choisie, il y est **déplacé** (l'interrupteur copie/déplacer est masqué). Le choix « Ne pas copier » marque seulement l'article « gardé ». Entrée confirme, Échap annule. ↶ annule la copie (elle va à la Corbeille Windows) ou ramène le dossier déplacé à sa place. Un déplacement entre deux disques est refusé : garder une copie.
- **🗑 ÉLIMINER** : il faut **maintenir** le bouton **2 secondes** (un anneau se remplit autour de la souris) ; au clavier, maintenir la flèche gauche. Un glissé vers la gauche n'élimine plus. Toujours la Corbeille Windows, jamais de suppression définitive.
- **✨ Finition…** : demande un traitement (monter la qualité, alléger, photoréaliste, un peu cartoon, peint à la main, low poly, retexturer). La demande est enregistrée dans la fiche (`finitions`, état « demandée ») et, d'abord, dans la base des tâches : souhait « Finition de … » de Steve pour **le spécialiste des personnages**, via Genie (comme « À corriger »). Le menu « Voir → Finitions demandées » les liste. Pour **Retexturer**, un champ demande la couleur ou la matière (Entrée envoie, Échap annule) ; ce texte libre est enregistré dans `fiche.finitions[].precision` et repris dans la note du souhait.
  - **Le traitement s'exécute** (CLI `Workshop/Core/finitions.js`, lancé par un bot ; la liste des commandes est dans ce fichier, le menu la lit) :
    - `node Workshop/Core/finitions.js liste` : la file (les fiches avec une finition « demandée »). `styles` : les commandes et ce qui est réellement exécutable. `traiter <chemin|id> [--une] [--ratio R] [--facteur F]` : traite les demandes de CET article (jamais tout le Catalogue d'un coup).
    - Avant toute modification, l'original (modèle et textures voisines) est copié dans `<article>/original/`, une seule fois, jamais écrasé ; chaque traitement repart de cette copie.
    - États dans la fiche : demandée → en cours → faite | erreur (avec `raison`). Définition : `noyau/etats.js` (ETAT_FINITION).
    - **Exécutables (Blender 5.2, GROK_BLENDER pour un autre chemin)** : alléger (DECIMATE, 50 % des triangles), low poly (DECIMATE, 20 %), les deux surchargeables avec `--ratio` ; monter la qualité (textures x2, 4096 px max, par upscale IA local Real-ESRGAN, modèle realesrgan-x4plus, dans `Outils/RealESRGAN` ; repli sur l'interpolation Blender si l'outil manque ou échoue ; l'original est gardé) ; retexturer (couleur ou matière lue dans `fiche.finitions[].precision`). UV, matériaux et poids de squelette sont gardés ; un maillage avec clés de forme n'est pas allégé.
    - **Pas encore** : photoréaliste, un peu cartoon, peint à la main. Aucun moteur de style local n'est branché : la demande passe en erreur « non disponible » (original copié, modèle intact), sans filtre bidon.
    - Test : `node Workshop/Core/test-finitions.js` (catalogue temporaire, vrai Blender).
- **✎ Renommer** (à côté du titre) : change le nom dans la fiche et le nom du dossier (sans accents).
- **🎙 Dictée** : **maintenir Ctrl + Espace**, parler, relâcher (aucune espace n'est tapée). Dans un champ de texte (recherche, note, tags, contexte, stats, nom), le texte dicté s'ajoute à l'endroit du curseur. Sans champ actif : en mode Trier, il devient la note « à corriger » (Entrée pour envoyer) ; en mode Parcourir, c'est la recherche. Si le micro est refusé, un message explique comment l'autoriser (cadenas à gauche de l'adresse).
- **Mémoire de « Garder »** : la dernière destination (dossier, catégorie, copie ou déplacement) est reprise à l'ouverture suivante ; la catégorie suggérée reste cliquable. Utilise la reconnaissance vocale de Chrome (peut passer par un service en ligne) ; la dictée locale (Whisper) est prévue.
- Noms affichés : `Catalogue` = « Catalogue » (Catalogue Prophetie, Catalogue_Rodin et Assets y ont été fusionnés le 28 nov. 2026). La provenance et la licence restent dans la fiche (`origine`, `licence`), pas dans l'interface.

## Catégorie suggérée, stats et contexte (17 nov. 2026, suite 2)
- **Catégorie suggérée** : en gardant, la catégorie est proposée d'après le nom, le nom du dossier, les tags et le rayon (ex. Lit d'hôpital → `Props/Furniture`, Fourchette → `Props/Ustensiles`, Bateau de pêche → `Vehicles`). Une catégorie à deux niveaux (`Props/Furniture`) est permise ; si elle n'existe pas, elle est préremplie comme « nouvelle catégorie ». Les règles sont dans `serveur.js` (`REGLES`, `RAYON_DEF`) et se corrigent facilement.
- **Stats & contexte** (panneau pliable sous les tags), enregistrés dans la fiche de l'article, rien d'autre :
  - `contextes` : où l'objet va (chambre, cuisine, hôpital, mars…) ; `contextes_interdits` : où ce serait bizarre (un lit sur un patio) ;
  - `stats` : une par ligne `nom = valeur` (pv = 100, poids_kg = 12, confort = 7…) ; une ligne sans valeur n'est pas gardée ;
  - **Suggestions** : sous chaque champ (tags, contexte, contexte interdit, stats), une petite boîte lumineuse montre des pastilles « + cuisine », « + pv »… ; un clic ajoute l'élément **sans rien effacer** et la pastille disparaît. Elles proposent le tag de famille (ex. « ustensile »), les contextes, les contextes interdits et les NOMS de stats pertinents ; **les valeurs restent à remplir** (rien n'est inventé) ;
  - **Enregistrer** sauvegarde tout (stats, contextes, tags) et referme le panneau ; Entrée dans le champ des tags enregistre aussi les tags et referme le panneau ;
  - le nom « Catalogue Prophétie » désigne le dossier `Catalog/` ; le catalogue du Workshop (`Databases/Taches/catalogue`, vide au départ) s'affiche encore sous le libellé « Babillard : catalogue du projet » (clé `catalogue.racine.babillard` de `index.html`, à renommer avec le travail de traduction en cours) ;
  - la recherche trouve aussi les contextes (« cuisine » ressort tous les objets de cuisine).

## Choisir son catalogue (17 nov. 2026, suite 3)
- **🔍 Parcourir** (à droite du sélecteur de catalogue) : ouvre l'explorateur Windows pour choisir n'importe quel dossier comme catalogue à trier. Le choix est **retenu** d'une fois à l'autre (fichier `racines.json`, à côté du serveur ; ne pas le partager).
- **📁 Parcourir…** dans la fenêtre « Garder » : choisir avec l'explorateur le dossier de destination ; dans la liste des catégories, « Directement dans ce dossier » met l'article au premier niveau.
- **Tous les articles** rangés au catalogue sont montrés (modèle 3D ou non). Les cases « types activés » (section plus bas) choisissent lesquels compter dans l'arbre et la file.

## Corbeille et restauration
Les articles éliminés sont dans la Corbeille Windows (icône du Bureau). Si Annuler ne peut pas restaurer (ou après avoir quitté), ouvrir la Corbeille, clic droit sur le dossier de l'article, Restaurer. Le journal de toutes les actions : `journal.txt` (dans ce dossier).

## Sécurité
Le serveur n'écoute que 127.0.0.1. Il ne supprime qu'un dossier qui est sous une racine autorisée, qui contient un fiche.json, sans « .. » dans le chemin. Les racines sont les deux catalogues plus les chemins libres que vous tapez.

## Vu à l'écran (19 nov.)
Captures dans `captures-visu\` (archivées au ménage du 22 nov. 2026 dans `Archives/Menage-2026-11/Outils/TriCatalogue/`) : `avant_*.png` (Chrome headless sans WebGL : le modèle 3D reste vide, limite de la capture et non de l'outil) et `apres_*.png` (rendu logiciel SwiftShader : le modèle s'affiche).
- **Marche** : Trier (benne verte en 3D, boutons Éliminer / À corriger / Garder / Annuler, compteur 1/161), Parcourir (lit en 3D, Précédent / Suivant, suggestions de tags), Liste (tableau #, Nom, Rayon, Statut, Taille), arbre des rayons avec compteurs. Aucune erreur JS en console (seulement un avertissement GPU de SwiftShader).
- **Aucun son, aucun flash** à l'ouverture ; raccourcis clavier et dictée n'agissent que si la fenêtre a le focus.
- **Ajout** : paramètre de test en lecture seule `?vue=trier|parcourir|liste` (ouvre la vue directement).
- **Non vérifié à l'écran** (demande des clics) : fenêtre Garder, Finition, dictée, panneau Crédits (sous la ligne de flottaison du panneau gauche). `apres_accueil.png` est prise avant la fin du chargement du modèle (3D vide) : utiliser `?vue=trier`.
- **Reste cassé** : rien de constaté.

## Palier 2 : filtres par tag et par contexte (19 nov.)
- **Déjà en place avant ce palier** (vérifié) : stats, contextes, contextes interdits et tags sont lus et écrits dans le `fiche.json` de l'article (`stats` = objet `nom: valeur` ; `contextes`, `contextes_interdits`, `tags` = listes de textes), éditables dans le panneau « Stats & contexte », avec pastilles de suggestions. Seuls ces champs sont modifiés, rien d'autre dans la fiche.
- **Nouveau : deux filtres** sous le menu « Voir » : « Tous les tags » et « Tous les contextes », avec le nombre d'articles entre parenthèses, pour le dossier choisi dans l'arbre. Ils se combinent entre eux, avec la recherche et avec « Voir », et se mettent à jour après « Enregistrer ». API : `GET /api/facettes?dossier=` ; `/api/articles` accepte `&tag=` et `&contexte=` (sans accents ni casse).
- `WORKSHOP_PORT` et `WORKSHOP_NOIDLE` sont acceptés (en plus de `TRI_PORT` / `TRI_NOIDLE`).
- Test en lecture seule : `?vue=parcourir&tag=mobilier&contexte=chambre`.
- **Limite** : les pastilles de suggestions viennent toujours des règles internes de `serveur.js` (`REGLES`). `../noyau` et le plan d'architecture n'étaient pas lisibles dans cette session (accès refusé / noyau introuvable) : aucune suggestion du noyau n'est branchée, et la compatibilité exacte avec Jukebox / Perfect Motion / Voice Forge n'a pas pu être comparée à leur code.
- Vérifié : API sur un catalogue de test neuf (facettes, filtres seuls et combinés, écriture puis relecture de la fiche) ; capture `captures-visu\p2_parcourir.png` (modèle 3D vide : faux .glb de test).

## Le Catalogue lit tout (23 nov. 2026, Steve : « trier = le Catalogue »)
- **Tous les articles** rangés au catalogue se trient, plus seulement ceux qui ont un modèle 3D : animations, sons, voix, images, vidéos… L'aperçu suit le type : `.glb` dans model-viewer (comme avant) ; sinon la visionneuse partagée du Workshop (`Workshop/Core/visionneuse/`) : une **animation joue sur un modèle riggé UE5 au choix** (menu « Sur » : corps de base, races, personnages du Catalogue ; liste lue dans `Catalog/Characters` et `Assets/Tripo/{Corps,Races}`), un son se joue, une image s'affiche. Un catalogue libre hors de Grok_Engine garde seulement l'aperçu `.glb`.
- **Clip par clip** : un article qui a un `index.json` (ex. `Catalog/Characters/Animations/Library`, 184 animations) se trie animation par animation. Garder = statut dans la fiche de l'article (champ `clips`, sans copie) ; Éliminer (maintenir 2 s) = **le fichier de l'animation seul** à la Corbeille Windows, l'article reste ; ↶ annule (restauration depuis la Corbeille).
- **🔧 À corriger = une tâche**, liée à l'objet (`taches.db`, table `cibles`, via `Workshop/Core/objets.js`) pour le spécialiste des personnages, projet grok-engine. **La fiche n'est plus touchée** (ni statut ni note). La vue « À corriger » et la mention « Correctif en cours » sont lues dans la base ; la tâche fermée, l'objet revient. ↶ jette la tâche neuve (une tâche existante reçoit une note). Les anciennes fiches marquées `a-corriger` restent visibles dans la vue.
- **« Ouvrir dans … ↗ »** à côté du titre : l'atelier du métier (Perfect Motion pour une animation, Voice Forge pour une voix, SoulForge pour un personnage, Crazy Threads pour un vêtement, Jukebox pour une musique), ouvert dans le Workshop sur ce fichier (`#fichier=<chemin>`).
- Tests : `node Outils/TriCatalogue/test-catalogue-tout.js` (catalogue et base d'essai), `node Workshop/Core/test-corrections-outils.js`.

## Essayer un modèle (25 nov. 2026)
- Un **modèle** (article de `Catalog/Characters` avec un corps riggé `…rig_UE5.glb`, ex. Homme base, Femme elfe, Optimus) s'ouvre en mode **Essayer** : sa **version retenue** (`version_retenue` de la fiche, sinon la plus récente des `Essais/vN`) avec **ses propres animations** (`Catalog/Characters/Animations/Library/<source>/<Modèle>/idle|walk|run|jump.fbx` ; sinon la bibliothèque commune Quaternius).
- **Clic dans la vue** (ou 🎮 Essayer) : ↑ ↓ avancer / reculer, ← → tourner, Maj courir, Espace sauter ; la souris tourne la caméra, qui suit le modèle. **Échap** ou clic hors de la vue : le clavier revient au tri (les flèches ne trient pas pendant qu'on pilote).
- Les animaux (squelettes à eux) gardent l'aperçu 3D simple pour l'instant.

## Types activés (3 déc. 2026)
- **Quatre cases** sous le menu « Voir », au même niveau que les filtres tags et contextes : modèles 3D, sons et musiques, images et textures, animations. Toutes sont cochées au départ. Décocher un type le retire de l'arbre (dossiers et compteurs) et de la file. Recocher le remet.
- Un article se classe d'après son aperçu : modèle ou corps riggé → modèles 3D ; son → sons et musiques ; image → images et textures ; animation `.fbx` ou clip d'un `index.json` → animations. Un article qui n'est d'aucun de ces quatre (une vidéo seule, par exemple) reste visible.
- Le choix est retenu d'une fois à l'autre (`types.json`, à côté du serveur, comme `racines.json` ; ne pas le partager).
- API : `/api/arbre` et `/api/articles` acceptent `&types=modeles,sons,images,animations` (les types cochés). Sans paramètre, le serveur reprend `types.json`, ou tout coché s'il n'y a pas encore de fichier.
