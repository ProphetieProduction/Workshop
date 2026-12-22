# Crazy Threads (palier 1 étoffé, prototype autonome)

Photo vers pièces taguées, garde-robe, tenues sur un mannequin. Node.js seul, aucune dépendance, aucun compte.

## Lancer
Double-clic sur `Lancer.bat` (port 47842). Le serveur s'arrête seul quand la page est fermée.
Test : `WORKSHOP_PORT=47951 WORKSHOP_NOIDLE=1 GROK_DONNEES=<dossier neuf> node serveur.js`.
Les articles vont dans la liste de tâches : rayon `Vetements` (une pièce = un article) et rayon `Tenues`.

## Les trois onglets
1. **Couture** : glissez une photo (sur la boîte ou n'importe où dans l'onglet), déclarez les pièces (nom, emplacement, genre, matière, couleurs, tags, stats 0 à 10, contextes, **contextes interdits**) avec pastilles de suggestions tirées du catalogue. Rectangle optionnel pour situer la pièce. Les derniers choix (emplacement, genre, matière, contextes) sont mémorisés.
2. **Garde-robe** : grille (vignette recadrée sur la zone), filtres, recherche ; la fiche permet renommer, joindre un .glb, panneau Stats et contextes (tags, contextes, interdits, stats libres), retenir, « à corriger » (note obligatoire), éliminer en maintenant 2 s (statut seulement). Bouton « Annuler » (pile sur disque).
3. **Mannequin / Tenues** : le mannequin porte la **photo de la pièce** (recadrée sur sa zone, dans la forme de l'emplacement) ; « Voir les couleurs » bascule vers les aplats. Les pièces avec un .glb ont un bouton « Voir en 3D ». Une pièce par emplacement ; la tenue enregistrée agrège : stats moyennes, contextes communs (tous d'accord), tous les contextes, interdits, et signale un **conflit** (permis par une pièce, interdit par une autre). Pivotement, défilé.

## Vérifié
API par script : zone (clampée, ignorée si trop petite), photo, contextes interdits, renommer, annulation, agrégation des tenues. Logique de page par DOM factice (mannequin à photo, agrégation, mémoire).
**Non vu à l'écran** : tracé de zone à la souris, glisser-déposer réel, rendu du recadrage de vignette et de la photo dans le mannequin, « Faire pivoter », les fenêtres et l'anneau du kit. À regarder. Correction faite à la lecture du code : un dépôt sur la boîte pouvait charger la photo deux fois.

## Vu à l'écran (19 nov.)
Captures Chrome headless 1600x1000 sur un dossier de données temporaire (4 pièces de test) : `captures-visu\avant_*.png` et `apres_*.png`.
- **Marche** : en-tête, 3 onglets, Couture (photo chargée, formulaire, pastilles), Garde-robe (recadrage des vignettes sur la zone, filtres, fiche), Mannequin (photos de pièces recadrées dans les formes, ordre des couches, résumé des stats). Aucune erreur console JS.
- **Corrigé** : cartes de la garde-robe étirées à la hauteur de la plus grande (maintenant alignées en haut).
- **Paramètres de test** (lecture seule) : `?vue=couture|garde|mann`, `&photo=<url>`, `&fiche=1`, `&tenue=1`.
- **Reste non vu** (impossible sans souris) : tracé de zone, vrai glisser-déposer, « Faire pivoter », modales, « Voir en 3D » (aucun .glb). Le mannequin reste petit dans un grand panneau vide ; le manteau opaque cache le haut.

## Palier 2 : découpage automatique (19 nov.)
Bouton **Proposer les pièces** (onglet Couture, sous la photo). Local, gratuit, sans clé ni dépendance : segmentation en JS dans le navigateur.
- **Méthode** : fond = couleur médiane du bord ; premier plan = pixels éloignés du fond ; bandes horizontales de couleur homogène ; chaque pixel va à la bande la plus proche en couleur ; boîte serrée par bande. Emplacement déduit de la position (chapeau, haut, bas, souliers ; une bande couvrant 60 % de la hauteur = robe) ; objets de couleur différente sur les côtés = accessoire. Nom et couleur proposés (« Haut bleu »).
- **Validation** : liste de propositions (cadres numérotés turquoise sur la photo) ; on décoche, renomme, change l'emplacement, puis « Ajouter les pièces cochées » les verse dans le formulaire existant (zone et couleur préremplies ; matière, stats, contextes à compléter). Rien n'est enregistré sans « Enregistrer les pièces ».
- **ComfyUI** : `GET /api/segmentation/etat` sonde ComfyUI en HTTP (127.0.0.1:8188, `COMFY_PORT` pour changer). Il tournait au test et expose des nœuds `SAM3_Detect`, `TripoSegmentNode`, etc. ; la page l'indique. **Pas encore branché** : l'appel d'un workflow SAM3 exige un modèle et un graphe qui n'ont pas pu être vérifiés ici (le dossier ComfyUI était hors des dossiers autorisés de la passe).
- **Vérifié** : photo de test synthétique (fond uni, chapeau, haut, bas, souliers, sac) : 5 pièces proposées, zones serrées ; capture `captures-visu\p2_decoupe.png`. Paramètre de test : `?vue=couture&photo=<url>&auto=1`.
- **Limites** : fond uni requis (photo à plat ou mannequin sur fond neutre) ; deux pièces de même couleur côte à côte fusionnent ; une photo portée réelle (peau, plis, ombres) est à tester. Un vrai modèle SAM via ComfyUI sera plus fiable.

## Palier 3 : découpage par modèle local (28 nov.)
**Proposer les pièces** passe d'abord par un modèle de vêtements local : **SegFormer B2 Clothes** (`mattmdjaga/segformer_b2_clothes`, 110 Mo), sur la carte graphique, gratuit, sans clé.
- **Où** : modèle dans `Tools/Integrations/ComfyUI/models_dl/segmentation/segformer_b2_clothes` (hors dépôt) ; il tourne avec le Python de ComfyUI (`Tools/Integrations/ComfyUI/ComfyUI/.venv`, torch + transformers déjà là). ComfyUI n'a pas besoin d'être lancé.
- **Comment** : `segmenter.py` = ouvrier Python lancé par `serveur.js` à la première demande (`POST /api/segmenter`), modèle gardé en mémoire, arrêté après 5 min sans demande ou à la fermeture du serveur. Premier appel ~7 s (chargement), ensuite ~0,5 s par photo.
- **Ce qu'il rend** : une pièce par vêtement trouvé (chapeau, haut, jupe/pantalon -> bas, robe, souliers fusionnés, sac, ceinture, foulard, lunettes -> accessoire), boîte, couleur dominante et **découpe détourée** (PNG transparent). Nom proposé « Black dress », « Grey pants »…
- **Découpe enregistrée** : `Essais/decoupe.png` de l'article, champ `decoupe` de la fiche. La garde-robe montre la découpe ; le mannequin la pose dans la région du corps (le corps se voit là où la pièce s'arrête).
- **Repli** : photo sans personne (vêtement à plat), modèle absent ou erreur -> régions de couleur dans le navigateur (palier 2).
- **Essai seul** : `<python de ComfyUI> -I segmenter.py photo.jpg` écrit les découpes à côté de la photo.
- **Vérifié** : Amara (T-pose, gris sur gris : haut, pantalon, chaussettes) et Ani (robe noire en dentelle sur décor chargé : robe, talons), API de bout en bout sur un catalogue de test, captures des trois onglets.
- **Limites** : le modèle ne distingue pas manteau et haut (« haut » ; corriger l'emplacement) ; les lunettes de vue et les colliers ne sont pas détectés ; une pièce cachée (talon sous la robe) est découpée en partie. **Licence** du modèle : NVIDIA SegFormer, usage non commercial ; l'outil reste local, le modèle n'est jamais livré dans un jeu.

## Essai complet à la souris (28-29 nov.)
Chrome headless piloté par le protocole DevTools (vrais clics, glisser, touches, maintien), catalogue ET bases d'essai.
- **Vu et marche** : dépôt d'une photo, Proposer les pièces, Ajouter, **tracé de zone à la souris**, saisie, pastilles, Enregistrer ; garde-robe : fiche, renommer (fenêtre), à corriger (note obligatoire refusée vide, puis tâche via Genie), retenir, éliminer (clic court sans effet, maintien 2 s oui), Annuler, joindre un .glb, recherche ; mannequin : pièces mises/retirées, couleurs, pivoter, défilé, tenue enregistrée, Voir en 3D, liste des 24 mannequins. Aucune erreur JS.
- **Ajouté** : propositions **sûres cochées, douteuses décochées** (« douteuse ») : confiance du modèle >= 0,6 et pièce d'un seul tenant (sauf souliers), seuil mesuré sur 54 photos de référence (barbe lue « foulard », ailes de fée, objet sur l'établi : tous sous 0,55). Bouton **Fusionner les cochées** (une brassière lue « haut » + « robe » redevient une pièce : découpes recomposées à l'union des zones). Noms de couleur par teinte et clarté (un gris-bleu foncé n'est plus « brun »).
- **Corrigé** : libellé d'Annuler qui ne suivait pas la langue choisie (`libelleGeste` de workshop.js).
- **Pas fait** : vrai glisser-déposer depuis l'explorateur (le dépôt est simulé par un événement drop ; même gestionnaire).
- **Essai sans toucher aux vraies bases** : `GROK_DONNEES=<dossier neuf>` suffit (bases et exports y vont, aucun réveil ; `noyau/test-donnees-essai.js`). Avec `GROK_CATALOGUE` d'essai, la vue 3D des mannequins répond 403 (leurs .glb sont dans le vrai Catalogue) : normal en essai seulement.

## Cabine 3D : les pièces sur les corps de base (29 nov.)
Onglet Mannequin : les pièces détourées sont **portées par un corps du Catalogue**, qui tourne et marche. Choix de Steve : les corps de base (groupes Humains et Races : chauves, pose A, en sous-vêtements, rig UE5), **Homme base par défaut** ; le choix est retenu. « Silhouette 2D à plat » reste en dernier.
- **Fichier** : `cabine.js` (servi par `/api/cabine.js`, seul ou en module), sur `VISIONNEUSE` (three.js local, `adapterClip`). Le serveur d'un outil seul monte maintenant la route de la visionneuse (`noyau.js`), comme l'Accueil.
- **Méthode** : chaque pièce = une coque (copie du maillage du corps gonflée de quelques mm, même squelette : elle suit l'animation). La découpe y est projetée de face (la même de dos). Hauteur : la **silhouette** de la personne de la photo (`segmenter.py` la rend ; fiche `silhouette`) ramenée à la taille du mannequin ; sans silhouette entière : boîte d'emplacement d'après les os. Largeur : **rangée par rangée**, le tissu de la photo posé sur la largeur du corps à cette hauteur ; sous le bassin, **chaque jambe** prend sa moitié du tissu ; le tissu est rempli (bords et trous du détourage) et resserré de 8 % (franges teintées par le fond). Seuls les os permis par emplacement reçoivent la pièce (jamais un pantalon sur les mains).
- **Animations** : repos et marche du modèle (sinon la bibliothèque commune), bouton Marcher. Les clips Tripo tournent le corps quelques images après le départ : le cap des hanches est recalé sur la moyenne des 30 premières images de chaque état (mesuré au repos AVANT `adapterClip`, qui remet le squelette en pose de liaison tournée de 90° sur ces rigs).
- **Vu** (captures headless, WebGL) : la même tenue sur Homme base, Femme base, Homme gros, Femme grosse, Homme orc, Femme elfe ; de face, de côté, de dos, en marche.
- **Limites** : projection, pas une simulation de tissu ; une robe longue épouse chaque jambe (rien ne tombe entre les jambes) ; les manches d'une photo bras le long du corps se posent mal sur des bras en A ; le dos reprend l'image de face ; une pièce sans découpe (vieille pièce) n'est pas portée en 3D (signalé sous le mannequin) ; les pièces d'avant le 29 nov. n'ont pas de silhouette (boîte d'emplacement).

## Limites
- Le découpage est une proposition à valider, pas une certitude (voir palier 2).
- La photo est placée dans une forme 2D fixe (pas de drapé ni de morphologie) ; le .glb d'une pièce se voit à côté, sans habillage 3D du mannequin.
- Une pièce « éliminée » reste dans le catalogue mais n'est plus proposée pour les tenues. Rien ne supprime de fichier.

## Reste vers la version finale
conversation (références, coutures, plis, trous) ; défilé animé ; mode magasin (inventaire imposé par le jeu) ; vrai vêtement 3D (maillage et tissu) au lieu de la projection.

## Lot 5a (12 déc. 2026) : brouillons, tronc, moteur simulé

La fabrication part dans `crazythreads_lib.py` (type `vetement`) et `crazythreads.py`. `serveur.js` ne fait que lancer la commande (`--origine page`) et servir la page, `cabine.js` et les images. Il n'écrit rien dans le Catalogue. Les commandes complètes du développeur sont dans `Workshop/Core/LISEZMOI.md`.

« Enregistrer les pièces » crée un brouillon par pièce cochée (`POST /api/brouillons`). L'article arrive au Catalogue au geste « Entrer au catalogue ». L'onglet **Brouillons / Drafts** montre photo, découpe, essais, et les boutons garder, refaire, corriger, jeter, entrer au catalogue. Valider et retirer le oui ne sont pas sur cette page : le lien « voir dans le tri / see in the triage » mène au tri (défaut `http://127.0.0.1:47831/`, `?tri=` pour changer). La Garde-robe affiche la phrase exacte « aperçu simulé, aucun vêtement 3D ».

### Décisions de cette passe

- **Boxer = SousVetementBas.** La liste du vérificateur a cet emplacement. Un boxer est un sous-vêtement de base, pas un pantalon (`Bas`). Le repli couleur nomme les deux pièces de la photo d'essai `t_shirt_blanc` (Haut) et `boxer_gris` (SousVetementBas), méthode `regions-couleur`.
- **La description corrige un emplacement mal lu.** `manteau`, `veste` et `blouson` passent un Haut en Veste (le blouson du catalogue est une Veste ; SegFormer confond le manteau et le haut). Ça ne change pas un SousVetementBas. Si la description nomme à la fois le t-shirt et le boxer, on ne corrige pas : la photo a déjà séparé les pièces. Une description seule (« chaussettes blanches ») donne un brouillon sans découpe, emplacement Chaussettes.
- **Moteurs.** Seul `simule` tourne : `apercu.png` (découpe sur gris 196,196,196) et `rapport.json` (`moteur simulé, aucun vêtement 3D`). `coque_metahuman` répond `moteur coque_metahuman : pas dans ce lot (lot 5b), aucun vêtement 3D fabriqué`. Une pièce ample ou longue répond `pièce ample ou longue : fabrication à définir` (le message ne contient pas l'identifiant `a_definir_ample`). Aucun appel Meshy ni Tripo.
- **Tenue composée.** `POST /api/tenue` refuse toujours : `une tenue composée n'est pas un article du lot 5a`.
- **Retirer le oui ne supprime pas.** `Final\` est renommé `Final.AAAA-MM-JJ_HHMMSS`. Si l'écriture de la fiche échoue après ce renommage, `Final\` revient à sa place.
- **Tri, limite assumée.** `POST /api/garder` sur un article dont `fiche.entree_catalogue` est vrai appelle `valider` du tronc (version vide). Annuler ce geste (`garder-tronc`) appelle `retirer`. L'origine `tri` compte comme Steve. Le bouton KEEP de la page (`#bg`) ouvre encore la fenêtre « ranger » (`/api/promouvoir`) pour un article qui n'est pas un clip : ce n'est pas `valider`. `éliminer` envoie le dossier à la Corbeille et `à corriger` crée une tâche depuis le 23 nov. 2026 ; les brancher sur `noter_statut` casserait ces deux gestes. `noter_statut` existe sur le tronc et n'est pas branché. `setStatut` reste pour les fiches d'avant le tronc.
- **La fiche du brouillon réaffiche la licence.** Après corriger, le champ licence du formulaire reprend `source.licence`. Sans ça, le champ revenait vide et la licence avait l'air perdue.
- **Réception du 12 déc. 2026.** Les dix captures sont dans `captures-lot5a\`. La détection qui a servi est `regions-couleur` (`CT_SANS_SEGFORMER=1`) : T-shirt blanc en Haut, Boxer gris en SousVetementBas. SegFormer reste le chemin par défaut hors essai ; on ne l'a pas lancé sur cette photo gris sur gris, pour garder les deux pièces que le repli nomme.
- **Essais automatiques.** Les tests copient `fiche.json` et `folder.jpg` des trois articles, pas les maillages (le blouson usé fait environ 835 Mo). `Fabriques\articles.json` est lu sur place, avec `--liste`. `GROK_CATALOGUE` pointe un dossier `catalogue` dont le parent est privé, pour que les archives (`<parent>\Archives\Catalogue`) ne se mélangent pas au `%TEMP%\Archives` de la machine. `CT_SANS_SEGFORMER=1` force le repli couleur. Ne pas lancer `segmenter.py photo.jpg` en une fois : ce mode écrit des PNG à côté de la photo. Le mode ouvrier (entrée standard) n'écrit rien.
- **SegFormer.** NVIDIA, usage non commercial, outil local seulement. Pas de copie dans Marketing. Un seul ouvrier à la fois.

Les paliers 1 à 3 et la cabine (projection, une robe longue épouse chaque jambe) restent vrais pour l'aperçu dans le navigateur. Le lot 5b devra d'abord régler `coque_metahuman` sous UE 5.9 sur le t-shirt et le boxer, la projection de texture, et la tenue par défaut du corps SoulForge. Les pièces amples attendent le choix de Steve : port de la simulation Blender, Marvelous, ou Meshy.

### Décisions du lot 5b, point A (12 déc. 2026)

SegFormer sert les deux photos d'essai. La réponse dit `methode` `modele` et `raison_repli` vide. Le repli par couleurs n'est pas la méthode retenue : la capture 03 le montre déchiqueté, et l'écran dit « repli forcé », jamais « non installé ».

- **Vérité terrain.** Deux dessins par seuil de couleur ont été regardés et rejetés : l'ombre du t-shirt se confond avec le fond, le short était manqué, le sol clair était pris pour des souliers. Les polygones retenus sont le contour des étiquettes brutes du modèle (le vêtement vu en entier), dans `essai-lot5a/verite_terrain.json`. Les photos ne sont pas modifiées. Le test mesure le masque nettoyé contre ce contour.
- **Nettoyage.** Fermeture, puis confiance minimale 0,70 (les pieds nus du mannequin sont lus « souliers » vers 0,52 et sont écartés ; les souliers blancs de la photo 2 sont vers 0,93 et restent), puis retrait des pixels plus proches de la couleur du corps que de la couleur du vêtement, puis fermeture de 3 et trous bouchés. L'ouverture a été essayée et laissée : elle mange le bord.
- **Morsure du t-shirt mannequin.** L'ombre à gauche (luminance médiane 183) est plus proche du gris du mannequin (147) que du blanc (239). La garder ferait échouer le critère « moins de 2 % de peau ». Elle est retirée. IoU 0,9413, aire 0,9492, peau 0,87 %, bras sous la manche 0, périmètre²/aire 1,282.
- **Souliers.** Deux composantes du même ordre sont reliées par un pont d'un pixel, 4-connexe, pour le critère « un seul morceau d'au moins 97 % ». Le fil se voit. IoU 0,9167 (seuil 0,80), peau 1,04 %, périmètre 1,428, côté 97 px.
- **Sous-vêtement, règle géométrique.** Un bas dont l'ourlet est au-dessus de 60 % de la silhouette est un SousVetementBas. Mesuré : boxer du mannequin 0,578, short de la personne 0,642. Le short reste Bas. Ce n'est pas un nom écrit pour une photo.
- **Noms.** Couleur et emplacement : Haut blanc, Sous-vêtement gris, Bas gris, Chaussures blanches. Le repli couleur pose encore les identifiants `t_shirt_blanc` et `boxer_gris`, parce que le test du 5a les cherche. Le nom affiché « Boxer gris » n'est plus dans la lib. Le mot `boxer` reste une famille.
- **Raisons de repli.** `force`, `modele_absent`, `python_absent`, `echec`, `delai`, `aucune_piece`, ou vide si le modèle a servi. « non installé » seulement pour `modele_absent`. Une image unie donne `aucune_piece`.
- **Couleurs du matériau** (décision 11, pour la fabrication) : t-shirt 239, 237, 238 ; boxer 83, 83, 85. Les souliers de la photo 2 sont découpés et notés, pas fabriqués.
- **Vérifié.** `test_segmentation.py` : 0 échec. `test-lot5.js` : 12 cas. `test-lot5b.js` (A5) : 6 cas. Captures regardées : `captures-lot5b/01-decoupe-mannequin.png` (morsure visible, mesures sous l'image), `02-decoupe-personne.png`, `03-secours-signale.png`.

### Décisions du lot 5b, point B (12 déc. 2026)

- **Copies du test (B1).** `test_copies_honnetes` copie lui-même les trois articles (`blouson_cuir_noir_use`, `blouson_cuir_noir_long`, `tshirt_noir_use`) dans un dossier temporaire unique `lot5b-copies-*` : la fiche, la vignette, et chaque fichier relatif listé dans `fichiers`. Il les met en lecture seule, les contrôle, puis supprime le dossier. Le dossier fixe `%TEMP%\lot5a-copies-articles` a été effacé avant le test. Aucun autre test du 5a ne lit ce chemin : les autres essais passent par `mkdtemp`. Preuve : 10 tests, 0 échec, sur le Python 3.11.8 d'Unreal et sur le Python 3.12.16 de ComfyUI. `Fabriques\articles.json` est toujours lu sur place.
- **Qui écrit un statut dans le tri.** Déjà le tronc, et laissé ainsi : `/api/garder` d'un article `entree_catalogue` appelle `valider` ; son annulation appelle `retirer_oui`. Branchés sur `noter_statut` pour ce lot, articles du tronc seulement : `/api/eliminer` (statut `elimine`, le dossier reste), `/api/corriger` (statut `a-corriger`, pas de tâche du 23 nov.), et `/api/annuler` de ces deux gestes (il rappelle `noter_statut` avec l'ancien statut). Le bouton GARDER visible, pour un article du tronc, appelle `/api/garder` et n'ouvre pas la fenêtre de rangement.
- **Laissé tel quel, volontairement.** Ce n'est pas un statut du tronc, ou ce n'est pas un article du tronc. Les réécrire aurait dépassé les routes demandées. `setStatut` écrit encore la fiche pour Garder d'un article qui n'est pas du tronc, et pour l'annulation de ce Garder. `/api/promouvoir` (la fenêtre de rangement) écrit `retenu` lui-même. `/api/stats` écrit stats, contextes et tags. `/api/finition` ajoute une finition. `/api/etiqueter` écrit les tags. `/api/renommer` écrit le nom. Éliminer un article hors tronc envoie le dossier à la Corbeille. À corriger hors tronc crée la tâche du 23 nov. et ne touche pas la fiche. Les clips (garder, éliminer, annuler) passent par `poserStatutClip` et, pour éliminer, par la Corbeille du fichier seul. L'annulation d'un promouvoir, d'un renommage ou d'un à-corriger hors tronc réécrit la fiche directement.
- **Capture 6.** Jeter « chaussettes blanches » depuis la page : le brouillon disparaît et le chemin d'archive s'affiche. Après rechargement, la page relit la fiche du boxer : licence `maison`. Le t-shirt reste. Catalogue temporaire, pas le vrai.
- **Vérifié.** `test-lot5b.js` : 9 cas (A5, captures 01 à 06, B3 : page, commande et tri appellent `noter_statut`, `valider` et `retirer_oui`). `test-lot5.js` : 12 cas, inchangé. `TriCatalogue\test-catalogue-tout.js` : 10 cas, inchangé. Captures regardées : `04-tri-eliminer.png` (à valider, toast éliminé, puis Tous et statut éliminé, ligne `noter_statut`), `05-tri-a-corriger.png` (à valider, toast à corriger, puis statut à corriger, ligne `noter_statut`), `06-jeter-archive.png` (archive des chaussettes, licence `maison` après rechargement).

### Décisions du lot 5b, point C (12 déc. 2026)

Les deux pièces sont des coques du corps femme (`SKM_Body_femme.fbx`), coupées dans `vetement_moulant.py`. `vetement_depuis_corps.py` n'est pas modifié. Pas de simulation de tissu, pas de Meshy, pas de Tripo. Les FBX de travail restent dans le dossier temporaire `lot5b-c` jusqu'à la livraison.

- **Longueurs lues sur la photo, posées sur un corps sans tête.** La silhouette du mannequin va de y 54 à 1192 (hauteur 1139). Le col est à la fraction 0,1349, soit la hauteur de la tête. Le maillage MetaHuman s'arrête à z 1,309 et n'a pas de tête : on ne plaque pas la fraction sur toute la hauteur du corps. Formule : `z = 1,3092 − (f − 0,1349) / (1 − 0,1349) × (1,3092 − (−0,0021))`. Ourlet f 0,4691 → z 0,8026. Taille f 0,4639 → z 0,8105. Bas de jambe f 0,5796 → z 0,6351.
- **Manches.** La frontière entre le haut et les bras nus est à f 0,270, pas une longueur nulle. Sur le bras, t 0,806 de l'épaule au coude, plan de coupe vers la main.
- **Écarts.** T-shirt 5,7 mm, boxer 2,2 mm. L'écart entre les deux est 3,5 mm, dans la bande 2 à 4 mm. 6,0 et 2,0 collaient à la limite et le bruit de ±0,5 mm la dépassait. Couleurs unies : t-shirt (239, 237, 238), boxer (83, 83, 85), rugosité 0,55. Pas de projection de photo.
- **Entrejambe.** z 0,750, le sommet le plus bas du filtre |x| < 0,045 entre 0,75 et 0,88. Au-dessus, un sommet qui pèse sur les deux jambes à plus de 0,05 voit ces poids passer au bassin. Rien d'autre n'est retiré. Pas de groupe `root` : `correctiveRoot` reste.
- **Col.** Trou du cou soudé, puis 48 plans tangents, rayon 7 cm, puis suppression de l'intérieur. Une boucle de 48 sommets. Sur un corps sans tête, ce col se lit large. On ne le recoupe pas.
- **Géométrie au repos.** `test_geometrie_moulante.py` : `GEOMETRIE_OK`. T-shirt : 4 boucles, ourlet z 0,8018 écart-type 0,949 mm, écart peau min 5,305 / p50 5,700 / max 5,900 mm, hors 0 sur 8453. Boxer : 3 boucles, taille z 0,8103 écart-type 0,520 mm, écart min 1,816 / p50 2,200 / max 2,400 mm, hors 0 sur 1855. Poids : sans 0, plus de 4 : 0, interdits 0, deux jambes 0. Armature 341 os, aucun ajout.
- **Sillon fessier, défaut nommé, trois tours déjà faits.** Huit sommets au milieu du dos, x ≈ 0, z ≈ 0,80 à 0,81. Le creux est plus étroit que l'empilement de 2 à 4 mm. Les pousser dehors sort de la bande de ±0,5 mm à la peau. `pont_creux` a été essayé et retiré (t-shirt hors 89). Le boxer reste `a-corriger` pour ce sillon. Le t-shirt passe ses contrôles propres au repos.
- **Mouvement.** Les clips Tripo n'ont pas les mêmes axes de repos (cuisses proches de 180°, bassin 129°). Copier la translation, ou multiplier la rotation sans la conjuguer, couche le corps. On conjugue la rotation locale et on ne copie pas la translation. L'os `root` du clip n'existe pas sur le MetaHuman : il est listé, pas deviné. 79 os partagés, 341 au corps, les correctifs restent au repos. Caméra sur le bassin.
- **Traversées.** Pas zéro. Pire image : t-shirt, `fold_arms` frame 359, 1198 sommets ; boxer, `climb` frame 43, 822. Le saut montre un trou du boxer à l'aine. Coque de 2,2 / 5,7 mm, sans forme corrective : la hanche et l'aisselle laissent passer la peau dès que le membre plie. Les deux pièces restent `a-corriger` pour le mouvement. On ne relance pas un quatrième tour de coupe.
- **Vidéo.** Blender 5.2 n'a pas le format d'image FFMPEG. Les 72 PNG (3 s de course puis 3 s de montée, 12 images/s) sont assemblés en MP4 `mp4v` par OpenCV déjà présent : 6,0 s, 640×800, lu et rouvert (72 images). Fichier : `%TEMP%\lot5b-c\mouvement\mouvement_run_climb.mp4`.
- **Rendus regardés.** Face, trois-quarts, dos, gros plan de l'ourlet (le premier gros plan visait le plat du torse et a été recadré), face sur fond sombre. Captures `07-tshirt-rendus.png`, `08-boxer-rendus.png`, `09-traversees.png` (le trou du saut à côté des comptes), `10-mouvement-planche.png` (course, saut, montée).
- **Vérifié.** `test_geometrie_moulante.py` : `GEOMETRIE_OK`. `test_controle_traversees.py` : `CONTROLE_OK`, 8 clips, somme des sommets fautifs 10190, défaut nommé, les deux pièces `a-corriger`, vidéo 6,0 s.

### Décisions du lot 5b, point D (12 déc. 2026)

- **D1, fait.** Un lancement de `lancer.ps1` avec `sf_vetement.py` sous UE 5.9. Journal `Saved\Personnages\sf_vetement.log` jusqu'à FIN. Pour chaque pièce : SKM, CA, OA, WI, DF, DFO dans `Content\Vetements\TShirtBase` et `Content\Vetements\BoxerBase`. Squelette `metahuman_base_skel`. Debardeur et TShirtMH inchangés (MD5 d'avant). L'éditeur de ce lancement est fermé.
- **D2, pas fait. Pas de troisième lancement.** La décision 1 limite Unreal à deux lancements. Le second (PID 11096, 15 h 00, fermé par `lancer.ps1` après FIN, environ 67 s) a copié Base_Femme dans `/Game/Vetements/EssaiLot5b` sans enregistrer l'original. Le boxer est entré dans l'emplacement `Outfits`. Le t-shirt a été refusé : la pipeline n'a que cet emplacement, et il n'en garde qu'un. `add_instance_component` n'existe pas sur `MetaHumanDefaultEditorPipelineActor`. Le script a écrit ERREUR puis FIN. Aucune photo. Le dossier d'essai n'est pas sur le disque. `Lvl_Casting` n'a pas été créé. Base_Femme MD5 `315E4E0C98C749905532BC183B4252C3`, Base_Homme MD5 `F1E61BF968CA5E4D958AF152F2413269`, identiques à l'empreinte d'avant.
- **Correctif laissé dans le script, non relancé.** `sf_lot5b_porter.py` (à côté de `lancer.ps1`, seul endroit d'où le lanceur charge un script) : les deux pièces tentent `Outfits` ; la dernière sélectionnée reste l'article de garde-robe ; l'autre est un `SkeletalMeshActor` teinté (blanc ou gris) qui suit le maillage du corps. La caméra est sur +X, comme `mh_tpose`. Aucun niveau n'est enregistré. Ce correctif n'a pas été exécuté : un troisième lancement romprait la décision 1.
- **Décision 7 non tranchée au point D.** Pas de photo de Base_Homme. On ne déclare ni `unisexe` ni `femme` tant que la photo manque. Au point E, le troisième lancement est toujours interdit : le repli du brief s'applique (genre `femme`, note « variante homme à définir »).
- **Vérifié après D.** `test-lot5b.js` : 9 cas, captures 01 à 10. Aucun UnrealEditor ouvert. Port 48000 toujours le PID 15420. `.uproject` inchangés. Plugin `GrokPersonnages.uplugin` non modifié (579 octets, MD5 `680D562C1E4BB2A5D92D183C5811C3F5`).

### Décisions du lot 5b, point E (12 déc. 2026)

Le vérificateur refuse `etat pret` si la coque ne tient pas. Il ne bloque pas l'entrée. Les deux articles sont dans un catalogue temporaire, pas dans le vrai Catalogue.

- **Genre.** `femme`, note « variante homme à définir ». `unisexe` exigerait les deux corps vus corrects. Cette photo n'existera pas dans ce lot.
- **Licence.** `maison`, comme la capture 6. Sans licence, l'entrée est refusée.
- **État.** `a_adapter` avant l'entrée (geste `corriger`). `entrer_au_catalogue` pose `a-valider` et laisse `version_retenue` vide. Les défauts de mouvement restent des avertissements, pas un `etat pret`.
- **Identifiants.** `tshirt_blanc_base` (Haut, couche 1) et `boxer_gris_base` (SousVetementBas, couche 0). Le moteur `coque_metahuman` ne copie la fabrication que si l'identifiant contient `tshirt`, `t_shirt` ou `boxer`. Un chapeau est refusé avec « aucun vêtement 3D », rien n'est laissé.
- **Tenue.** `Garde-robe\Tenues\tenue_defaut_base` dans la copie temporaire seulement. Le slug du Catalogue changerait les `_` en `-`, donc le dossier porte le nom du brief. `controler_tenue` accepte les deux pièces (couches 0 puis 1). Elle n'est pas copiée au vrai Catalogue.
- **Page.** Le bandeau des brouillons et celui de la garde-robe disent « coque MetaHuman, vêtement 3D » quand tous les essais affichés sont une coque. Sinon la phrase « aperçu simulé, aucun vêtement 3D » reste, et elle reste dans le source pour le moteur simulé.
- **Verdicts, les deux articles.** Entrée catalogue : oui. Prêt MetaHuman : non. Code 1. Aucun bloquant. Avertissements : vignette vide ; nœuds `portables.ts` à définir ; peau et auto-intersection non nulles sur idle, walk, run, jump, sit et fold_arms (boxer, t-shirt, et la série `couche` du JSON pour la peau) ; défaut nommé (hanche, aisselle, sillon fessier, trois tours de géométrie déjà faits). `climb` et `lift_heavy` sont dans le JSON, donc pas d'avertissement « à définir » pour ces clips. Le contrat (os, boucles, écarts 5,7 mm et 2,2 mm, recouvrement 2,00 à 3,97 mm) ne produit pas d'avertissement.
- **Captures regardées.** `captures-lot5b\16-brouillons-reels.png` (les deux brouillons, essai `v1 - coque_metahuman 2026-12-12`, la phrase coque, pas « aperçu simulé »). `captures-lot5b\17-verificateur.png` (le texte ci-dessus). Les captures 11 à 15 n'existent pas.
- **Livraison non faite.** D2 a échoué, la décision 7 n'a pas de photo, les pièces ne sont pas prêtes MetaHuman. L'étape 9 ne copie rien dans le vrai Catalogue.
- **Vérifié.** `test_verifier_vetement.py` : 13 tests, Python 3.11 et 3.12. `test_entree_catalogue.py` : 8 tests. `test-lot5.js` : 12 cas, deux fois. `test-modules-outils.js` : 4. `test-donnees-essai.js` : 5. `test-renommer-catalogue.js` : 4. `test-catalogue-tout.js` : 10. `test-lot4.js` : 11. `test-accueil.js` : 7. `test-lot2.js` : 9. `test-lot3.js` : 7. Catalogue temporaire : `%USERPROFILE%\AppData\Local\Temp\lot5b-e-epav0isj\catalogue`.

### Lot 5c (12 déc. 2026) : la porte du kit d'Epic, non passée ; tests autonomes faits

Brief : `BRIEF-LOT5C-CRAZYTHREAD.md`, validé par Steve le 12 déc. 2026 à 16 h 07. Rapport : `RAPPORT-LOT5C.md`. Verdict : `captures-lot5c/porte.txt`.

- **Porte : non.** Deux lancements d'Unreal (la limite). Le kit se porte par le flux d'Epic sur les deux doublons : le haut et le bas sont visibles. La sonde G2 est acceptée (deux articles dans `Outfits`). Le refus du 5b venait de `set_single_slot_selection`, qui remplace la sélection. Restent non prouvés : les couleurs à l'écran, la peau sous les poses, le torse caché après assemblage. Les étapes 1 et 3 ne sont pas faites.
- **Appris (noms réels, journal) :**
  - Les paramètres d'instance n'existent que sur la collection de prévisualisation. La collection interne répond « Collection is not built ».
  - La carte cachée est `pipeline.editor_pipeline.hidden_face_map_texture`, une structure qui pointe vers `DG_BodyShapeA_BodyMask`.
  - Les paramètres d'exécution visent `diffuse_color` des matériaux `M_DG_bodyShape*_Shirt` / `_Short`. Le haut et le bas sont donc séparables par matériau.
  - Les corps de base portent déjà `WI_DefaultGarment` à l'ouverture. Base_Femme prend la morphologie bodyShapeB, Base_Homme bodyShapeA.
  - `build_meta_human` refuse : « Le personnage n'est pas squelettisé ».
  - `AnimSequence.get_controller` n'existe pas en Python. Les poses viennent de `mhc_body_rom_body` du plugin, échantillonné par `AnimationLibrary.get_bone_pose_for_time`.
- **Décision :** le brouillon du moteur `variante_kit` et de la découpe reliée (1.1 à 1.4) a été écrit pendant le lancement 2, puis retiré de la lib. La porte a échoué et la décision 0.6 interdit l'étape 1. Il est gardé, non testé, dans `captures-lot5c/brouillon-etape1-variante_kit.diff`.
- **Étape 2, faite :**
  - `test_segmentation.py` tourne avec n'importe quel Python. Sans numpy ou PIL, il se relance avec `C._py_segmenter()` (`-I -X utf8`). Sans le Python de ComfyUI, il écrit SAUT et sa raison. Résultat : 49 ok, 0 échec, avec le Python d'Unreal comme avec celui de ComfyUI, mêmes lignes.
  - `test_controle_traversees.py` n'a plus d'argument obligatoire. Il travaille dans `mkdtemp` : rapport valide accepté, rapport fautif refusé, dossier effacé.
  - 2.3 : `test_segmentation.py` (`lot5b-uni.png`) passe en `mkdtemp`. `test_geometrie_moulante.py` ne lit plus `%TEMP%\lot5b-c` par défaut : SAUT avec sa raison.
  - `test-lot5.js` lit encore `%TEMP%\lot5a-empreintes`, les empreintes du 5a. Non modifié : la liste des tests le veut inchangé. Ce dossier a été remis dans %TEMP% après la preuve 2.2. Les 88 autres restes lot5a/lot5b sont dans `%USERPROFILE%\AppData\Local\lot5-restes-temp-2026-12-12`.
