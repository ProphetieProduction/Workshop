# Perfect Motion : le jeu (dossier `jeu/`)

Perfect Motion **s'ouvre directement dans le monde** : le modèle humain de base se tient dans la grande salle et on le contrôle tout de suite
(souris verrouillée, caméra à la troisième personne). On valide ses animations en jouant ; quand quelque chose cloche, on met en pause et on corrige.
Premier jet du 27 nov. 2026. L'ancien éditeur (liste d'animations, curseurs) existe toujours : adresse `…/m/perfectmotion/#studio`.

## Touches (`Input.json`, comme les jeux du studio : aucune touche dans le code)
| Touche | Action |
|---|---|
| W/Z A/Q S D | se déplacer (QWERTY et AZERTY) |
| Maj | courir |
| Espace | sauter (vraie trajectoire : 0,86 m de haut, 0,7 s en l'air) |
| E | interagir (s'asseoir sur un fauteuil, se lever) |
| G | Démarche et gestes du corps actif. Choisir « Haut du corps » pour saluer en marchant ou rester assis. Un geste « Corps entier » cède la place au déplacement. |
| H | choisir le personnage (Modèles Crowd / **Personnages Wannabe**), comme dans Overwatch |
| P | **pause = mode correction** |
| Échap | rendre la souris (menu « Cliquer pour reprendre ») |
Souris = regarder, molette = zoom. Pour changer une touche : modifier `Input.json` (Ctrl n'est pas utilisé : Ctrl+W ferme la fenêtre). La touche C (accroupi, glissade) reviendra avec les animations.

## Diriger une scène avec G

- **Partenaire et tenue**. Debout sur une surface plane et dégagée, inviter un second corps, puis choisir la poignée de main ou le passage du témoin. On peut interrompre un échange. Dès que le témoin change de main, seul le receveur le conserve. Marcher met fin au duo. La cape courte réagit aux déplacements et à l’assise du premier acteur.
- **Visage et voix**. Sur les dix corps humains calibrés, choisir une expression et le gros plan. Sélectionner un fichier audio local pour animer la bouche selon son volume. Les sons ne sont pas envoyés au serveur. Les autres corps conservent leur géométrie.
- **Composer**. Décrire jusqu’à cinq actions, par exemple « Salue la foule, applaudis et termine par une révérence ». Le modèle local choisit et rythme les clips du corps actif. Les fondus sont calculés à 30 images/s. Le brouillon se joue et se corrige avec P. Enregistrer sous crée un nouveau GLB de mouvement dans Retouches. Le catalogue reste intact pendant la prévisualisation. Le serveur utilise le dossier WakeModels de Genesis ou PERFECTMOTION_MODELS (vulkan6800/llama-cli.exe, Direct.jinja et le fichier GGUF sélectionné par PERFECTMOTION_MODEL, Qwen3-4B-Q4_K_M.gguf par défaut). Seule la composition demande ce modèle.
- **Prises**. Inviter le partenaire et ajouter la cape avant de démarrer. Jouer puis revenir avec G, arrêter, nommer et sauvegarder. La liste permet de rouvrir chaque prise (60 s maximum), de changer de point de vue et de parcourir les images dans les deux sens. Les transformations finales des deux corps, les doigts, les canaux du visage, les sommets de la cape, le contact et le témoin sont conservés. Le fichier audio reste local. Changer le rig rend la prise incompatible et déclenche un avertissement.
- **Genesis**. « Envoyer à Genesis » remplace seulement preview.pmv, l’aperçu de répétition à 18 articulations par acteur. Il conserve le contact, le porteur et les expressions. Dans Motion Vault, appuyer sur I.

## Les animations du corps
Perfect Motion lit les FBX dans `Catalog/Characters/Body/Base/<groupe>/<corps>/Animations/`. Une correction de remplacement active dans `Catalog/Characters/Animations/Retouches/<corps>/` prend la priorité. Une sauvegarde sous un autre nom ajoute un geste dans G. Les extraits de saut se sauvegardent uniquement sous un autre nom.

- **Marche et course** partagent leur phase lors d'un changement d'allure. Les styles neutre, en colère, ivre et âgé modifient la posture en jeu. Le geste du haut du corps se superpose à cette posture puis s'efface. Les pieds restent pilotés par le mouvement de base.
- **Correction** avec P sur le clip de base. Pour éditer un salut, le jouer avec G en mode corps entier. Les styles, les superpositions et les contacts du fauteuil restent des adaptations en jeu, absentes du GLB sauvegardé.
- **Saut en trois temps** : élan (0,2 s), en l'air (0,7 s, trajectoire réelle `SAUT_PHYS`, sommet ~0,84 m), réception (0,2 s). Le clip `jump` de Tripo est une série de 5 petits sautillements : on en tire trois morceaux (`segment` dans etats.mjs). C'est un dépannage ; le bon outil pour l'améliorer est la pause (P).
- **Assise** avec E près d'un fauteuil. Approche, descente, assise, lever et sortie sont réversibles pendant le transfert du poids. E permet de changer d'avis. La hauteur du coussin, le bord, les jambes et les semelles déterminent l'appui. Les jambes courtes peuvent pendre. Un geste du corps entier demande d'abord au personnage de se lever.

## La pause (mode correction)
Le monde se fige, un panneau s'ouvre à droite, le personnage reste visible. On **clique sur une partie du corps** (un os est saisi, repère orange ; les os « de torsion » ramènent à l'os principal),
on **glisse** (haut/bas = avant/arrière, gauche/droite = côté, Maj = torsion), on règle l'instant (◀ ▶), « Garder cette correction », puis
« Enregistrer sous » (nouvelle animation, l'originale ne bouge pas) ou « Remplacer l'originale » (archivée, jamais effacée). Les retouches vont dans
`Catalog/Characters/Animations/Retouches/<Corps>/` et arrivent « à valider » au Catalogue. **Placer un pied ou une main** : on clique sur le pied, la main (ou un orteil, un doigt) et on glisse : le bout du membre suit la souris dans le plan de l'écran, le genou ou le coude suit (cinématique inverse à deux os, `ik.mjs`, longueurs d'os conservées, genou vers l'avant, coude vers l'arrière). Le pied ou la main garde son orientation. La correction agit autour de l'instant (±0,3 s) et apparaît dans la liste comme « Placer pied gauche ». Le choix de l'os se fait par proximité géométrique (pas par les poids de la peau, trop peu fiables sur ces modèles), avec priorité au pied et à la main. **Verrou** (menu « Moment » : « 📌 verrouillé ») : le pied ou la main reste au même endroit du monde sur toute la plage (±0,5 s ou toute l’animation, fondu de 0,15 s aux bords) : la pose est relue image par image et la jambe ou le bras est recalculé à chaque image (`cles` dans `correction.mjs`, testé : `node test-correction.mjs`). Les options « Autour d’ici » et « Toute l’animation » valent aussi pour le placement simple. Limites : un membre à la fois, le pied garde son orientation du monde (il ne tourne pas tout seul), supprimer une correction plus ancienne ne recalcule pas un verrou posé après elle.

## Les fichiers (chargés par page.html comme modules, sans redémarrer le serveur)
| Fichier | Rôle |
|---|---|
| `Input.json` | les touches |
| `etats.mjs` | **machine à états** : `ETAT`, `TABLE` (clip, vitesse, fondu), `CLIPS`, `SAUT_PHYS`, `suivant()`. Pur, testé : `node test-etats.mjs` |
| `entrees.mjs` | lit Input.json, clavier, Maj toujours lue sur l'évènement (jamais « coincée ») ; testé : `node test-entrees.mjs` |
| `correction.mjs` | rotation ajoutée à un os sur une zone de temps (fondu 0,15 s) |
| `ik.mjs` | placer un pied ou une main : cinématique inverse à deux os (pur, testé : `node test-ik.mjs`) |
| `salle.mjs` | la grande salle : 44 × 34 × 11 m, arène de 9,8 m, salons (Catalogue Rodin), baies sur la ville, rideaux ; liste des « interactifs » |
| `assise.mjs` | Calage du bassin et des appuis sur les deux fauteuils. Vérifier avec `node test-assise.mjs --tous`. |
| `styles.mjs` | Posture de marche et de course. Vérifier avec `node test-styles.mjs --catalog`. |
| `couches.mjs` | Gestes du haut du corps, transfert de poids et appui au sol. |
| `plateau.mjs` | Scène et durée de vie du duo, du tissu, du visage et de la prise. Les tests ciblés sont test-duo.mjs --tous, test-tissu.mjs --tous, test-visage.mjs --catalog et test-prises.mjs. |
| `pause.mjs` | le mode correction |
| `jeu.mjs` | rendu, personnage, entrées, caméra, choix du personnage, saut ; relie le tout |

## Ajouter un mouvement ou un objet interactif
1. Mouvement : une valeur dans `ETAT`, une ligne dans `TABLE`, une règle dans `suivant()`, un cas dans test-etats.mjs. Le clip : Tripo (`Characters/Body/Base/<groupe>/<corps>/Animations/<nom>.fbx`).
2. Objet : un élément dans `interactifs` de salle.mjs (x, z, rayon, verbe) ; l'action se branche dans `suivant()` / `surTransition()` de jeu.mjs.
3. Pas de booléens d'état : tout passe par `machine.etat`.

## Comment un clip joue sur un corps — `adapterClip` (Workshop/Core/visionneuse/visionneuse-client.js)
Les clips Tripo ont un squelette de repos bras pendants ; les rigs du catalogue (`Body/Game-ready UE5`) aussi. On prend la rotation du clip telle quelle (`reposVrai` = true).
(Le mode « local » pour un repos différent, essayé pour Quaternius, a été retiré.)

## Limites connues (premier jet)
- Accroupi, glissade, roulade : pas d'animation pour l'instant.
- Le contact avec le coussin utilise sa surface et son rebord. Les accoudoirs, le dossier et les voisins ne font pas l’objet d’une collision complète.
- Pas encore : parcours en hauteur, nage, véhicule, garde-robe simulée complète, PNJ autonomes.
- **Personnages (H)**. Le corps d’essai choisi est mémorisé sur le Wannabe. Sans choix explicite, le modèle de sa composition est proposé s’il est jouable. Une fiche incomplète demande un choix.
