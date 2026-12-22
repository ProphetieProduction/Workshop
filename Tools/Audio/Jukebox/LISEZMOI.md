# Jukebox (palier 1 avancé)

Bibliothèque musicale, fiches de prompts et générateur (via fournisseurs) du Workshop. Port 47845. Node.js seul, aucune dépendance, **aucun compte ni clé requis** : tous les fournisseurs sont désactivés par défaut.

## Lancer
Double-clic sur `Lancer.bat` (ou `node serveur.js`, puis http://127.0.0.1:47845). Test : `WORKSHOP_PORT=47955 WORKSHOP_NOIDLE=1 GROK_DONNEES=<dossier neuf> WORKSHOP_CONFIG=<dossier neuf> node serveur.js`.

## Parcours
1. **Prompts** : écrire un prompt (style, instruments, BPM, durée, humeur, usage) -> fiche « à générer » (rayon `Musique-prompts`).
2. **Générer** : choisir un fournisseur actif, estimer le coût (crédits, solde avant/après, réserve), générer ; le résultat arrive « à valider » avec ses variantes et stems, lié à la fiche de prompt. Fournisseur réel : confirmation de dépense obligatoire.
3. **Importer** (.wav .mp3 .ogg .m4a .flac) ce qui vient d'ailleurs ; la durée est enregistrée dans la fiche (aussi pour les anciennes pièces, calculée à l'affichage puis sauvée).
4. **Bibliothèque** (rayon `Musique`) : recherche, filtres, lecteur, modifier (titre, humeur, usage, BPM, tags, **contextes, contextes interdits, stats, « boucle sans coupure »**, pastilles de suggestions), sauver, **à corriger** (fenêtre, note obligatoire), **écarter = maintenir 2 s** (aucun fichier supprimé), **délier du prompt**, **variantes et stems** (écouter, ajouter).
5. **Fournisseurs** : interrupteur par fournisseur, crédits, date limite et alertes (lus dans l'inventaire), présence de clé (jamais la clé).
6. **Vitrine** : par fournisseur, ce qui a été fait avec ses crédits (morceaux, durée, dépense). Les essais simulés sont marqués.
7. **Annuler** (bouton ou Z) : pile **enregistrée sur disque** (`<dossier de données>/jukebox-annulations.json`), survit à l'arrêt du serveur.
Les derniers choix (filtres, onglet, volume, boucle, fournisseur/humeur/usage d'import, réglages de génération) sont mémorisés.

## Format
Pièce : `fiche.json` avec `variantes[{nom,fichier,duree}]`, `stems[{role,nom,fichier,duree}]`, `boucle`, `contextes`, `contextes_interdits`, `stats{}`, `generation{fournisseur_id,job,credits,unite,simule,date}`. Fichiers dans `Audio/`.

## Fournisseurs
`../noyau/fournisseurs.js` (API documentée en tête du fichier). Seul l'adaptateur « simulé » (local, sans réseau, ton synthétique) fonctionne ; Suno, ElevenLabs, Rodin, Tripo sont des squelettes non branchés. Clés : variable `WORKSHOP_CLE_<ID>` ou `cles.json` hors dépôt.

## Palier 2 : premier fournisseur réel (local, gratuit)
`fournisseur-local.js` (enregistré par `serveur.js`) : synthèse procédurale Node, sans réseau ni clé, WAV 16 bits mono 22,05 kHz, jusqu'à 30 s, 0 à 4 variantes. Le type de son est choisi par les mots du prompt : `nappe`, `drone`, `pluie`, `vent`, `pouls` (BPM), `clic`, `bip`, `whoosh`, `impact` (nappe par défaut). Les ambiances (nappe, drone, vent, pluie) bouclent sans coupure. Coût : 0, unité « gratuit », sans confirmation de dépense ni clé (route `lancer` du Jukebox court-circuite l'exigence du noyau pour ce fournisseur seulement ; il reste à activer par l'interrupteur). Les pièces ne sont pas marquées « simulé ».
Testé le 19 nov. : serveur de test, 5 générations (pluie, drone, clic, pouls, nappe), pièces créées, WAV valides, vitrine à jour. Captures (archivées au ménage du 22 nov. 2026 dans `Archives/Menage-2026-11/Tools/Audio/Jukebox/`) `captures-visu\p2_*.png`.
- **Adaptateur ElevenLabs : NON fait.** La passe n'avait pas le droit de lire `Grok_Engine\.keys\` ni d'écrire dans `../noyau/` : impossible de savoir si une clé existe et de modifier `fournisseurs.js`. À refaire avec ces accès (adaptateur ElevenLabs, confirmation + estimation, test à sec jusqu'à la requête construite).
- Reste : écouter les sons générés (qualité jugée à l'oreille par Steve), stems locaux, solde « inconnu » affiché pour le local (à remplacer par « gratuit »).

## Limites connues
- Interface vue à l'écran le 19 nov. (voir section « Vu à l'écran » en bas) ; les actions par clic (fenêtres, génération) restent à voir.
- Fichiers en base64 (limite 120 Mo). Les pièces générées en test simulé sont des tons de 8 kHz, pas de la musique.
- Pas de points de boucle (début/fin) : seulement l'indicateur « boucle ».
- La pile d'annulation du Jukebox est propre à l'outil (celle du kit `/api/noyau/annuler` n'est pas utilisée, car il faut annuler aussi les liens et ajouts de fichiers).
- Les fichiers audio ajoutés puis annulés restent sur disque (rien ne s'efface).
- Pas de champ-dossier (loupe) : rien à choisir au palier 1.

## Vu à l'écran (19 nov.)
Capturé avec Chrome headless (1600×1000, serveur de test avec 2 pièces importées et 1 fiche de prompt), captures dans `captures-visu\` (`avant_*.png`, `apres_*.png`). Paramètre de test `?vue=<biblio|importer|prompts|gen|fourn|vitrine>` : ouvre directement un onglet.
- **Marche** : les 6 vues s'affichent, aucune erreur console JS, aucun son ni flash à l'ouverture. Bibliothèque (cartes, filtres, lecteur), Importer, Prompts, Fournisseurs (interrupteurs, clés « absente »), Vitrine (pièces, durées) sont lisibles.
- **Corrigé** : champs numériques (BPM, durée, variantes) étroits qui désalignaient les grilles de Prompts, Importer et Générer.
- **Reste à voir** : Générer avec le fournisseur simulé actif (variantes/stems), les fenêtres (Modifier, À corriger, Variantes & stems) et le maintien 2 s d'« Écarter » : actions par clic, non capturées. Le contenu n'occupe que ~900 px à gauche sur grand écran. Le nom d'une fiche de prompt est coupé à 40 caractères.

## Reste vers la version finale
Adaptateur réel (clé locale, solde par API si offert), téléchargement asynchrone long, comparaison côte à côte de fournisseurs, points de boucle, transitions et direction musicale adaptative (P3), pièce décor 3D, vérification visuelle complète.
