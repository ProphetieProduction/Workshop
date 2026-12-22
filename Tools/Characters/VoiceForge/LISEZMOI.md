# Voice Forge

**Casting et studio** (refait dans la nuit du 10 déc. 2026, après l'avis de Steve sur la v1 : trop de texte et de curseurs, voix de départ Windows mauvaises). Tout est local et gratuit : aucun compte, aucune clé, aucun crédit.

## 🗂️ Voix : l'explorateur (onglet ouvert par défaut, 12 déc. 2026)

**Où cliquer.** En haut à gauche : le menu des racines (Voix du Catalogue par défaut, Sons, Catalogue, prises de Voice Forge) ou un chemin libre (absolu, ou relatif à Grok_Engine) puis Entrée. L'arbre : ▸ ouvre un dossier, un clic sur son nom liste **toutes les voix en dessous** (sous-dossiers compris). Au centre : recherche, filtre par état, ▶ écoute le fichier principal (maître, sinon démo, sinon référence). Un clic sur une voix l'ouvre à droite : ses audios (▶, « retoucher » choisit celui qu'on retouche), sa fiche (lecture seule), les leviers, « ▶ Écouter » (aperçu), « ↺ Remettre à zéro », « 💾 Enregistrer sous… » (destination = le dossier ouvert, modifiable ; un nom neuf). Tout est en lecture seule sauf « Enregistrer sous », qui crée un nouveau dossier ; un dossier qui existe déjà est refusé, `Database/Classeur` aussi.

**Routes** (code : `explorateur.js`, branché dans `serveur.js`) :
- `GET /api/explorateur/racines`
- `GET /api/explorateur/dossiers?chemin=`
- `GET /api/explorateur/voix?chemin=&q=&etat=&moteur=` (`etat=sans` : sans état ; `moteur=inconnu` : sans moteur lu)
- `GET /api/explorateur/detail?chemin=` (dossier-voix ou fichier audio)
- `GET /api/explorateur/son?chemin=` (audio seulement)
- `GET /api/explorateur/leviers` (effets et bornes)
- `POST /api/explorateur/apercu { source, fichier?, reglages }` → `{ fichier, duree, reglages }` (dans les données, `voiceforge/explorateur`)
- `POST /api/explorateur/enregistrer-sous { source, fichier?, reglages, destination, nom }` → `{ chemin, audio, fiche }`
- `reglages` : `hauteur`, `vitesse`, `effet`, `gain_db`, `passe_haut_hz`, `passe_bas_hz`, `graves_db`, `mediums_db`, `aigus_db` (bornés par `moteur.js`).
- Test : `node Tools/Characters/VoiceForge/test-explorateur.js`.

## ⚙️ Moteurs et 🤝 Partenaires (12 déc. 2026)

**Où cliquer.** Onglet « ⚙️ Moteurs » : chaque moteur de voix, vérifié sur cette machine (nom, local ou en ligne, gratuit ou payant, licence, installé ou non, à quoi il sert ici). Dans « 🗂️ Voix », la colonne Moteur et le filtre du même nom montrent qui a fait la voix (lu dans sa fiche). Bouton « 🤝 Partenaires », en haut : des suggestions de services payants ; un lien ouvre le navigateur. Rien ne se paie depuis Voice Forge.

**Routes** (code : `moteurs.js`, `partenaires.json`, branché dans `serveur.js`) :
- `GET /api/moteurs`
- `GET /api/partenaires`
- Test : `node Tools/Characters/VoiceForge/test-moteurs.js`.

## 🧪 Fabrique : les voix modèles (12 déc. 2026)

La recette des voix modèles (`Catalog/Characters/Voices/Base/`) est **dans le code** : le paquet Python `recette/` (le standard, chaque étape, les règles de choix). Ce fichier dit seulement où cliquer ; le détail vit dans le code.

**Où cliquer** (onglet « 🧪 Fabrique ») : à gauche la liste des voix (● = étape faite) et « ＋ Nouvelle voix » (ID, description physique en anglais, description en français, nom court ; ou l'ID d'une voix dont on reprend la graine). Au centre la voix ouverte : « ⏩ Tout enchaîner », « 🔎 Essai (sans GPU) », puis une ligne par étape avec « Essai » et « Lancer / Refaire ». Dessous : les graines candidates (▶, « Prendre celle-ci »), les prises des paragraphes (▶, ✓ pour en choisir une autre), les invites (▶, « Prendre »), puis graine, maître et écoute. À droite : les travaux (en attente, en cours, fini, échec ; « Arrêter ») et leur journal. Une voix approuvée ou verrouillée n'est plus modifiable.

**Routes** (code : `recette.js`, branché dans `serveur.js`) :
- `GET /api/recette/standard`, `GET /api/recette/voix`, `GET /api/recette/detail?id=`
- `POST /api/recette/definir { id, description, description_fr, nom_court, accent?, candidats?, plage_f0?, source? }`
- `POST /api/recette/essai { etape, id }` (rien n'est chargé, rien n'est écrit)
- `POST /api/recette/choisir { id, etape: choisir_graine|choisir_segments|choisir_invite, seed | prises | segment }`
- `POST /api/recette/lancer { etape, id }` → `{ travail }` (une étape ou `nouvelle_voix`, en file, un travail à la fois)
- `GET /api/recette/travaux`, `GET /api/recette/journal?id=`, `POST /api/recette/arreter { id }`

**Ligne de commande** (depuis `Tools/Characters/VoiceForge`, n'importe quel interprète de la liste ci-dessous) : `moteur\.venv-mesure\Scripts\python.exe -m recette --aide` (commandes `standard`, `etat`, `definir`, une commande par étape, `nouvelle_voix`, option `--essai`).

**Installé** : étapes GPU avec le `.venv` d'`Tools/Integrations/Qwen3-TTS` (poids locaux, hors ligne) ; mesures (Resemblyzer, faster-whisper, CPU) dans `moteur/.venv-mesure` (hors git ; refaire : `uv venv moteur/.venv-mesure --python 3.12`, puis `uv pip install` de `torch` (index CPU de PyTorch), `faster-whisper librosa soundfile imageio-ffmpeg webrtcvad-wheels "numpy<2.3" scipy typing`, et `resemblyzer==0.1.4 --no-deps`), puis une fois `python -m recette preparer` (télécharge le modèle de transcription). Dossier de travail : `<données>/voiceforge/recette` (hors git).

**Tests** : `node Tools/Characters/VoiceForge/test-recette.js` ; `moteur\.venv-mesure\Scripts\python.exe -m recette.test_recette` (depuis `Tools/Characters/VoiceForge`). Aucun ne touche au GPU ni au Catalogue.

## Les deux écrans (`index.html`)

- **🎭 Casting** : « Qui cherches-tu ? » ; on clique femme / homme, l'âge (ado, jeune, adulte, âgé), le timbre (douce, rauque, grave, aiguë, cassée, puissante, soufflée, sensuelle), l'attitude (assurée, joueuse, timide, froide, autoritaire, fatiguée, menaçante, joyeuse), autre chose en mots libres, la langue (drapeaux) ; **AUDITIONNER** : quatre voix NEUVES, une à la fois (~15 s chacune), chacune avec son visage et ▶ ; « Je la prends ».
- **🎙️ Studio** : la voix choisie en grand ; le **gros micro** : on le maintient, on parle, on relâche, **elle répète ta phrase** avec sa voix (ton jeu, ton rythme) ; ou on écrit une réplique (▶ Dire) avec l'émotion (😌 → 🔥) ; les effets en icônes (sans effet, radio, robot, écho béton, géant, la ville) ; les prises s'empilent, ⭐ choisit la démo ; **Ranger au Catalogue** (un nom) crée `Catalog/Characters/Voices/<nom>/` : `demo.wav`, `reference.wav` (le timbre de la voix), `fiche.json` (genre, âge, langue, description, tags, réglages).
- **Mes voix** (en haut à droite) : les voix du Catalogue en petits visages ; un clic = au studio avec cette voix.
- « Mes voix » liste aussi les voix modèles du catalogue (`Sons/Voix/Modeles`, état lu dans la fiche, approuvées d'abord, puis les autres, puis les essais ; référence = l'invite retenue). Test : `node Tools/Characters/VoiceForge/test-galerie.js` (11 déc. 2026).

## Les moteurs (`moteur/`, `moteur.js`)

- **Voix d'un personnage : Qwen3-TTS 1.7B Base** (clonage d'une voix modèle du catalogue), service `moteur/serveur_modele.py` (port 47868) ; voir « Voix d'un personnage (moteur) » plus bas.

- **Casting : Qwen3-TTS 1.7B VoiceDesign** (Alibaba, Apache 2.0), une voix à partir d'une description ; `moteur/.venv-qwen` (torch 2.11 cu128), service `moteur/serveur_design.py` (port 47867), 4,4 Go de mémoire vidéo, s'éteint après 5 min sans travail.
- **Parle-répète : ChatterboxVC** (conversion de voix), dans le service du studio (route `/convertir`).

- **Chatterbox** (Resemble AI, licence MIT), sur la carte graphique (RTX 3060 : ~6,6 Go de mémoire vidéo ; trois prises en 12 à 16 s une fois chaud). Anglais (modèle anglais) et 22 autres langues dont le français (modèle multilingue). Imite le timbre d'un échantillon de quelques secondes.
- `moteur/serveur_voix.py` : service local (127.0.0.1:47866) démarré par Voice Forge au premier besoin (la page le réveille à l'ouverture) ; il garde les modèles chargés et **s'éteint seul après 20 min sans travail** (la mémoire vidéo revient à Unreal).
- `moteur.js` : démarre le service, demande les prises, applique vitesse, hauteur et effet (ffmpeg), range la voix.
- Installation (une fois) : `uv venv --python 3.12 moteur/.venv` puis `uv pip install --python moteur/.venv/Scripts/python.exe chatterbox-tts "setuptools<81" --extra-index-url https://download.pytorch.org/whl/cu124 --index-strategy unsafe-best-match` ; `.venv` et modèles hors git (cache Hugging Face).
- **Voix de départ** : `moteur/departs.ps1 -Sortie <données>/voiceforge/departs` fabrique un échantillon par voix Windows installée (7 sur ce PC : Hortense, Caroline, Julie, Claude, Paul en français ; Linda, Richard en anglais).

## Voix d'un personnage (moteur)

Un personnage prend une voix modèle approuvée du catalogue (`Catalog/Characters/Voices/Base/VM-*-02`), la règle, l'écoute. Moteur et écran faits le 11 déc. 2026.

- **Service** `moteur/serveur_modele.py`, port **47868** (`VOICEFORGE_MODELE_PORT`), lancé avec `moteur/.venv-qwen` au premier besoin (`demarrer('modele')`, ou `POST /api/studio/allumer {service:'modele'}`), s'éteint seul après 5 min sans travail. Qwen3-TTS **Base 1.7B** (poids locaux `Tools/Integrations/Qwen3-TTS/modeles/`, hors ligne), bfloat16, sdpa. Il clone la voix depuis son **invite retenue** (`reference/<id>__prompt_retenu.wav` + son texte), comme la recette des voix : `GEN`, `seed_all`, `trim` et le chemin des poids Base viennent du paquet `recette/` de Voice Forge (une seule source). L'invite est gardée en mémoire par fichier. `POST /cloner {prompt_wav, prompt_texte, texte, langue, graine?, dossier, nom}` → WAV mono 24 kHz.
- **Mémoire vidéo** : sur « CUDA out of memory », il vide le cache, attend 15 s et réessaie (3 fois) ; ensuite il **passe au CPU** (même modèle, chargé une fois, plus lent) jusqu'à son extinction et le dit (`appareil: "cpu"`). `VOICEFORGE_MODELE_CPU=0` coupe ce repli (erreur lisible). Il ne touche à aucun autre processus.
- **Node** : `moteur.direModele({ modele, texte, langue?, hauteur, vitesse, effet, graine? })` retrouve la voix par son id (`galerie.js`, partagé avec « Mes voix »), puis applique les réglages du personnage avec le même traitement que le studio (`bornes()` : hauteur −8..+8 demi-tons, vitesse 0,6..1,6, effet parmi ceux du studio). Langue par défaut : celle de la fiche de la voix, sinon `en`. Sortie WAV mono 48 kHz dans les données (`voiceforge/prises`).
- **Route** `POST /api/studio/dire-modele { modele, texte, hauteur, vitesse, effet, jeu?, graine?, langue? }` → `{ ok, prises:[{fichier, duree, graine}], appareil, graine, langue, reglages, jeu, jeu_applique }`.
- **Limite : la note de jeu** (« posée, la voix baisse sous pression ») est acceptée et doit être enregistrée avec le personnage, mais **ce moteur ne la joue pas** : le modèle Base clone un timbre et `generate_voice_clone` (qwen-tts 0.1.1) n'a aucun paramètre de consigne. La route renvoie `jeu_applique: false`.
- **Écran « 🗣️ Voix des personnages »** (3e onglet) : à gauche les personnages du Classeur (leur voix actuelle) ; au centre les voix modèles **approuvées** (les essais -01 n'y sont pas, sauf celle qu'un personnage a déjà), ▶ pour la démo ; puis les réglages : hauteur (−8..+8 demi-tons), vitesse (×0,6..×1,6), effet (icônes du studio), note de jeu, une phrase d'essai dans la langue de la voix, « ▶ Écouter » (`dire-modele`, les 6 dernières prises restent) et « 💾 Enregistrer avec le personnage » (actif seulement si quelque chose a changé). Choisir un personnage recharge sa voix et ses réglages enregistrés. L'onglet réveille le service « modèle ».
- **Enregistrement** : `POST /api/studio/voix-personnage { personnage, modele, hauteur, vitesse, effet, jeu, raison?, confirmer? }` passe par `noyau/composition.js composer()` (seul écrivain, auteur `voiceforge` : historique + export vers le bloc « personnage » de la fiche.json de l'article). `composition.voix` = `Catalog/Characters/Voices/Base/<ID>` (chemin exigé par composition.js) ; `composition.reglages.voix` = `{ modele, hauteur_demi_tons, vitesse, effet, jeu, depuis, raison }`, bornés comme le moteur (`bornes()`) avant d'être écrits ; `depuis` = date du jour (AAAA-MM-JJ, heure de la machine) quand la voix modèle change, sinon la date d'origine est gardée ; `raison` = texte facultatif (300 car.) ou `null`. composer fusionne les réglages : les autres clés (`yeux`…) restent. Réponse : `{ ok, personnage, ecrit: { voix, reglages_voix }, export: { fiche, exporte } }`. Refus : sans personnage 400, personnage inconnu 404, voix modèle inconnue 404, voix modèle ni `approuvee` ni `verrouillee` 400 (`cle: 'nonApprouvee'`) sauf `confirmer: true` (l'écran le demande). `GET /api/studio/personnages` relit voix et réglages. La fiche de la voix modèle n'est pas touchée (la composition fait foi).
- Test : `node Tools/Characters/VoiceForge/test-modele.js` (Node seul, sans modèle ; route d'enregistrement sur un classeur d'essai) ; `--reel` ajoute une vraie phrase avec VM-F35-CLAIRE-02 (dossier de données d'essai, service fermé à la fin).

## Donner une voix à un personnage

**Ouvrir l'outil maintenant.**
- Dans le Workshop : http://127.0.0.1:48000/m/voiceforge/ (Voice Forge est un module de l'Accueil). L'Accueil tourne déjà si la tâche planifiée « Workshop - Accueil » est installée ; sinon `node Workshop/Interface/serveur.js` (ou `Workshop/Interface/Lancer.bat`, qui ouvre aussi la fenêtre).
- Seul : `node Tools/Characters/VoiceForge/serveur.js`, puis http://127.0.0.1:47844.
- **Un serveur déjà lancé garde l'ancien code** : après une mise à jour de Voice Forge, relancer l'Accueil (voir « Lancer, redémarrer » dans `Outils/Workshop/LISEZMOI.md` : arrêter ce qui écoute sur 48000, puis `Start-ScheduledTask -TaskName 'Workshop - Accueil'`), ou arrêter et relancer `VoiceForge/serveur.js`.

**Avant** : le personnage doit être au Classeur (recette `Catalog/Characters/RECETTE-PERSONNAGE.md`) : `node Workshop/Core/personnages.js ajouter "Nom" --numero N --qui <toi>`, puis `node Workshop/Core/composition.js composer <personnage> --article <dossier de l'article> --qui <toi>` pour le relier à son article du Catalogue. Sans personnage, l'onglet le dit.

**À l'écran** (onglet « 🗣️ Voix des personnages ») :
1. choisir le personnage à gauche (sa voix et ses réglages enregistrés se rechargent) ;
2. choisir une voix modèle approuvée (▶ pour sa démo) ;
3. régler hauteur, vitesse, effet ; écrire la note de jeu et, si on veut, la raison de ce choix ;
4. « ▶ Écouter » une phrase d'essai (la première fois, le moteur se charge) ;
5. « 💾 Enregistrer avec le personnage ». Une voix qui n'est pas approuvée (ex. un essai -01 qu'il avait déjà) demande une confirmation. Sous le bouton : ce qui a été écrit (voix, réglages, depuis) et si la fiche.json de l'article a été mise à jour.

**Où la voix est écrite** : `Database/Classeur/classeur.db`, table `composition` : `voix` (`Catalog/Characters/Voices/Base/<ID>`) et `reglages.voix` (`{ modele, hauteur_demi_tons, vitesse, effet, jeu, depuis, raison }`), avec l'historique ; puis la copie exportée dans la `fiche.json` de l'article (`personnage.voix`, `personnage.reglages.voix`). Sans article relié, rien n'est exporté (l'écran le dit). La base fait foi ; la fiche de la voix modèle n'est pas touchée.

**Limite** : la note de jeu est gardée avec le personnage, mais le moteur actuel (Qwen3-TTS Base, clonage) ne la joue pas.

## Reste

- Parler avec la voix (question au micro, réponse à voix haute) : reconnaissance de la parole locale + modèle de langage + la voix.
- Les séries de répliques (coller un texte, tout générer, garder, exporter pour un jeu) dans le nouveau studio.
- L'ancienne page (radio, fiches, répliques, attribuer à un personnage) est gardée dans `ancien.html` (plus servie) ; ses routes `/api/voix/*` marchent encore.

---

## Historique : l'ancien laboratoire (18 nov. 2026)

Laboratoire de voix : parler avec une voix « à la radio », la façonner, la sauvegarder au catalogue (rayon `Voix`).
Port 47844. Node.js seul, aucun compte, aucun jeton, aucune clé. Version du 18 nov. 2026 (interface selon `PRINCIPES-INTERFACE.md`).

## Lancer
`node serveur.js` dans ce dossier, puis http://127.0.0.1:47844 (il n'y a pas de `Lancer.bat` dans ce dossier ; dans le Workshop : http://127.0.0.1:48000/m/voiceforge/). Test : `WORKSHOP_PORT=47953 WORKSHOP_NOIDLE=1 GROK_DONNEES=<dossier neuf>`.

## Fonctions
- **La radio** : on parle (Chrome) ou on écrit ; la voix répond à voix haute, bandeau « EN ONDES ». Répertoire de répliques modifiable. **Tester le micro** : niveau pendant 5 s, messages clairs (refusé, absent, occupé).
- **Régler la voix** : voix du système, vitesse, hauteur, volume, texte d'essai (derniers réglages mémorisés), nom, personnalité, accent, langue, notes, tags (pastilles).
- **Fiches** : « Enregistrer » crée un article `Voix/<nom>` (jamais d'écrasement). Entendre, Charger, Renommer (fenêtre), À corriger (note obligatoire), Écarter en maintenant 2 s, Remettre à valider, **Annuler le dernier geste** (survit à l'arrêt du serveur).
- **Échantillons sonores** dans la fiche (dossier `Echantillons/`) : fabriqués avec la **voix Windows** (System.Speech, local, sans navigateur, vitesse/hauteur/volume appliqués), **enregistrés au micro** (convertis en WAV) ou **importés** (wav, mp3, ogg, m4a, flac, 25 Mo max). Les fichiers sont gardés pour toujours ; annuler retire seulement la référence.
- **Comparer côte à côte** : « comparer » sur plusieurs fiches (et le réglage actuel), même texte, ▶ par voix ou « Tout jouer à la suite ».
- **Personnages** : « Attribuer » écrit `voix: {id, nom}` dans la fiche du personnage (même forme que SoulForge ; SoulForge n'est pas appelé) et `personnages[]` dans la fiche de voix. Un personnage n'a qu'une voix ; l'ancienne perd le personnage de sa liste. Annulable.
- **Contextes, contextes interdits, stats** avec pastilles de suggestions du noyau.
- **Fournisseurs** : adaptateurs de voix de `noyau/fournisseurs.js`, désactivés par défaut.

- **Répliques de la voix (palier 2)** : section « Répliques de la voix » dans le détail d'une fiche. Chaque réplique a texte, contexte, émotion, échantillon et statut (à écouter / retenue / à corriger [note obligatoire] / écartée). Ajouter à la main, **importer un .txt ou .md** (une réplique par ligne ; puces, numéros, `>` et titres `#` ignorés ; `texte | contexte | émotion` accepté ; doublons ignorés), **générer** les échantillons avec la voix Windows de la fiche (réglages de la fiche appliqués ; une réplique ou toutes celles sans échantillon), écouter, retenir, **exporter le lot retenu** : copie en `Lots/lot-AAAAMMJJHHMM/<voix>_<premiers-mots>.wav` + `lot.json` (texte, contexte, émotion, durée). Changer le texte d'une réplique l'envoie « à régénérer ». Tout est annulable (« Annuler le dernier geste »). Lien direct : `/#voix=<nom de la fiche>`.
- Distinct de l'ancien répertoire de la radio (champ `repliques[]`, simples chaînes pour le bot de la colonne de gauche) : inchangé.

## Fiche de voix
`type:'voix', repertoire[{id, texte, contexte, emotion, statut, note, fichier (Repliques/<id>.wav), duree, date, perime}], voix_systeme, langue, vitesse, hauteur, volume, accent, personnalite, texte_essai, repliques[], notes, tags[], contextes[], contextes_interdits[], stats{}, echantillons[{fichier, source, date, duree, note}], personnages[{id, nom}], version_de`.

## Testé
Serveur : liste des voix Windows (Hortense fr-FR, Zira en-US), **synthèse réelle** d'un .wav valide (4,2 s) rangé dans la fiche, refus d'un format inconnu, import wav, annulations (échantillon, statut, tags, attribution), attribution entre deux voix, personnages, fournisseurs. **Non vérifié** : tout ce qui touche au navigateur (micro, niveau, enregistrement, voix du navigateur, comparaison audible, anneau de 2 s, fenêtres) ; seule la syntaxe du script a été contrôlée.

## Limites et reste vers la version finale
- Les voix du navigateur (Chrome/Edge « Natural ») ne sont pas capturables ; l'échantillon « Windows » peut donc différer de ce qu'on entend au navigateur.
- **Transcription locale Whisper** (piste, pas faite) : un adaptateur `outils:['transcription']` qui lance `whisper.cpp` (exécutable + modèle hors dépôt) sur le .wav enregistré ; le micro produit déjà du WAV mono 16 bits. Remplacerait la dictée Chrome (aussi dans le noyau).
- Vraie conversation (modèle de langage) : pas faite.
- Fournisseurs de voix : aucun adaptateur écrit ; à ajouter dans `noyau/fournisseurs.js` (`outils:['voix']`) ; le fichier retourné par `recuperer()` irait dans l'échantillon de la fiche.
- Renommer change le nom de la fiche, pas le dossier. Écarter = statut, pas la Corbeille Windows.
- Répliques en jeu (palier 3) et lecture des échantillons par les jeux : à faire.

## Vu à l'écran (19 nov.)
Chrome headless 1600 px, serveur de test (port 47975, dossier de données neuf). Captures (archivées au ménage du 22 nov. 2026 dans `Archives/Menage-2026-11/Tools/Characters/VoiceForge/`) : `captures-visu\avant_*.png` et `apres_*.png` (accueil, radio, regler, fiches ; l'outil est une seule page à trois colonnes, les vues sont identiques).
- **Marche (vu)** : la page se charge, aucune erreur JS console, aucun son ni flash à l'ouverture ; 27 voix Windows listées (dont 7 dans la langue de l'installation), curseurs, texte d'essai, fournisseurs (Simulé activé, ElevenLabs désactivé), colonne Voix sauvegardées vide avec message clair.
- **Corrigé** : le répertoire de répliques était blanc sur fond sombre ; il suit maintenant le thème.
- **Pas vérifiable en headless** : micro, voix du navigateur, comparaison audible, anneau de 2 s, fenêtres de dialogue, fiches avec échantillons (aucune fiche créée à l'écran).
- **Reste** : rien de cassé vu ; les fonctions audio restent à essayer à la main dans Chrome.

## Palier 2 : répliques (19 nov.)
Vérifié (serveur de test port 47985, dossier de données neuf, `WORKSHOP_NOIDLE=1`) : ajout, refus du vide, import .md (puces, numéros, citation, titre, doublon), refus d'un fichier sans réplique, génération réelle de 5 .wav avec la voix Hortense (2,4 à 3,1 s), statuts, note obligatoire pour « à corriger », texte changé = périmé puis régénéré seul, export de 2 retenues en .wav valides (RIFF) + lot.json, annulation, id inconnu 404, chemin hors catalogue refusé. Capture : `captures-visu\p2_repliques.png` (fiche à 5 répliques, tous statuts). **Non vérifié** : l'écoute au clic (lecteur audio, pas de clic en headless), la fenêtre « À corriger » / « Modifier », le sélecteur de fichier d'import.
**Reste** : lire une réplique avec la voix du navigateur (seule la voix Windows est exportée), échantillons par réplique aussi pour les fournisseurs en ligne, répliques en jeu (palier 3), supprimer définitivement une réplique (aujourd'hui : écarter).
