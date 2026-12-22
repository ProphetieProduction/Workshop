# Perfect Motion

Workshop → Perfect Motion → Takes. Record a performance, stop, save and replay it from another session. P edits the source clip. G opens the performance controls. Select a rehearsal body in SoulForge or H for an unbound Wannabe. This choice leaves the authored character and approval state intact.

Run `node Workshop/Core/projets.js production` and use `perfectMotion` for the installed commands and sample recipes. A CLI take and a live take use the same playback and integrity checks. Local recordings are stored in `Catalog/Characters/Animations/Performances/<id>.pmt`. Preserve these and the rig files separately from Git. Use `PERFECTMOTION_TAKES` for isolated rehearsals.

For a Workshop performance, use `--livrable motion` on `ajouter` or `souhait`. Any title works. For delivery, include the task id in the recipe and supply a new receipt path ending in `.motion.json` to record. Commit that receipt with the task id. The project lead receives the replay link for review. Technical verification alone never promotes the take.

## Atelier HTML (correction d’animations)

L'atelier qui **corrige une animation**, sur le modèle de ton choix, **sans Blender** (Steve, 23-26 nov. 2026). Module du Workshop :
il vit dans le serveur du Workshop (`/m/perfectmotion/`, la caméra du plateau de tournage), sans port ni processus à lui.
Le **tri** des animations (garder, à corriger, éliminer) se fait au **Catalogue** ; le lien « Ouvrir dans Perfect Motion ↗ » y mène.

## Utilisation
- À gauche : **les animations du modèle choisi** (le dossier où elles sont rangées = son corps). « Communes à tous » = bibliothèques sans corps (Quaternius…), « Toutes » = tout le Catalogue (600 premières). **Cliquer une animation propre à un corps met ce corps** ; changer de modèle rejoue la même animation chez le nouveau, s'il l'a (26 nov. 2026).
- **Modèle** : n'importe quel corps riggé UE5 du Catalogue (homme et femme de base, races, robots) ; le choix est retenu.
- **Vitesse** : ×0,25 à ×2. **Ligne de temps** : glisser pour aller à un instant (pause) ; Espace = lecture / pause.
- **Corriger un os** (le genou qui dépasse…) : choisir l'os (groupés : jambes, bras, colonne, tête, doigts ; un repère orange le montre),
  puis trois curseurs (avant/arrière, côté, torsion, ±90°) sur **toute l'animation**, **autour d'ici** (±0,3 s) ou **de … à …** (Début ici / Fin ici),
  avec un fondu de 0,15 s. « Garder cette correction » l'ajoute à la liste (✕ pour la retirer) ; on en empile autant qu'on veut.
- **Enregistrer** : le navigateur écrit lui-même le fichier (.glb : le modèle riggé + l'animation retouchée).
  - **Remplacer** conserve les FBX du corps de base et en archive une copie. La retouche GLB active est relue à leur place. Le remplacement d’une retouche archive le GLB précédent.
  - **Enregistrer sous** un nouveau nom : nouvelle animation, l'originale ne bouge pas.
  - Les retouches vont dans `Catalog/Characters/Animations/Retouches/<Modèle>/` (fiche et index tenus par Perfect Motion) et arrivent « à valider » au Catalogue.

## Fichiers
`module.js` (API : `GET api/clips`, `POST api/enregistrer`), `page.html`, `test-module.js` (animations et Archives d'essai).
Pièces partagées : la visionneuse (`noyau/visionneuse/` : chargement, adaptation d'une animation aux os d'un modèle) et
`three/addons/exporters/GLTFExporter.js` (local, adapté à three r181). Si un jeu exige du .fbx, la conversion est une tâche pour un bot.

## Le jeu (27 nov. 2026)
Perfect Motion **s'ouvre dans un monde jouable** (grande salle, personnage contrôlé à la souris et au clavier). H choisit le personnage. G combine une démarche et un geste du corps entier ou du haut du corps. E permet de s’asseoir puis de se relever. P ouvre la correction du clip de base. L'éditeur décrit plus haut reste accessible par `#studio`. Voir `jeu/LISEZMOI.md`.
