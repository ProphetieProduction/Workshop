# Workshop 0.36.0

**Ceci est un aperçu précoce, qui n’est pas prêt pour la production. Sauvegardez vos données.**

Workshop est un tableau de travail local. Vous pouvez y déposer un souhait,
suivre une tâche et en vérifier le résultat. **Aucun modèle d’IA, compte
fournisseur ou crédit d’utilisation n’est inclus.** Un agent que vous
connectez peut utiliser ses propres services et occasionner des frais.

## Mode autonome et suite Prophecy Engine

Cette distribution GitHub de Workshop fonctionne **de façon entièrement autonome** : aucune installation du Launcher n’est requise, aucune mise à jour automatique ne tourne en arrière-plan, et vous pouvez choisir vos dossiers (`Catalog`, `Sources`, `Productions`, `Databases`) directement dans **Réglages → Dossiers du Workshop**.

Si vous souhaitez toute la suite d’outils avec des dossiers par défaut partagés pour l’ensemble du studio et les mises à jour automatiques, le **Launcher Prophecy Engine** est disponible sur [prophetieproduction.com/fr/engine/](https://prophetieproduction.com/fr/engine/) (version anglaise : [prophetieproduction.com/en/engine/](https://prophetieproduction.com/en/engine/)).

## Premier essai réversible

1. Extrayez le ZIP Windows x64 dans un dossier neuf. Lancez **Lancer.bat**
   depuis ce dossier. Node.js 24 est inclus dans le ZIP Windows. Aucune
   installation npm n’est nécessaire. Si le port est occupé, fermez votre
   autre instance ou choisissez un port libre avec `WORKSHOP_PORT`.
2. Vérifiez l’adresse affichée, par défaut `http://127.0.0.1:48000`.
   Ouvrez `/api/ping` sur **cette même origine**. Vous devez obtenir
   `ok: true`, `outil: "Accueil"` et un identifiant `instance` de 16
   caractères hexadécimaux. `node demarrer.cjs` vérifie aussi que cet
   identifiant correspond au dossier local. Ce test confirme la réponse
   du serveur Workshop. Il ne teste aucun fournisseur.
3. Ouvrez la liste des souhaits et proposez « Essai du tableau » sans
   contenu personnel. Actualisez pour retrouver la carte. Sans agent
   connecté, elle peut rester en attente.
4. Pour terminer, arrêtez le serveur avec **Ctrl+C** dans sa console Node
   réduite. Fermer l’onglet seul laisse le serveur ouvert. Vous pouvez
   supprimer le dossier d’essai après avoir vérifié qu’il contient
   uniquement cet essai et effacer les données du site dans le navigateur.

Pour connecter un agent disposant d’un accès HTTP à cette machine,
consultez `/agents` sur l’origine vérifiée. Utilisez les places actuellement
libres, conservez sa clé en privé et faites-lui lire la liste des tâches
avant de lui en confier une. Pour vérifier l’intégration de bout en bout,
faites-lui prendre la carte d’essai et inscrire une note, puis contrôlez
son état dans le tableau. [AGENTS.md](AGENTS.md) présente le protocole.

## Installation et relance

- **Installer.bat** copie le programme sous `%LOCALAPPDATA%\Programs\Workshop`,
  écrit le raccourci **Workshop** sur le Bureau et lance le serveur. Le
  raccourci et **Lancer.bat** réutilisent l’instance du même dossier si
  elle répond sur le port choisi. Un autre service sur ce port bloque
  l’ouverture. Aucun processus n’est arrêté automatiquement.
- Pour réinstaller, arrêtez d’abord le serveur, sauvegardez le profil et
  relancez **Installer.bat** depuis une extraction distincte. Même après
  un essai portable, les données et clés de la source restent à leur place.
  Un profil déjà dans la destination y reste. Utilisez des dossiers locaux,
  sans jonctions, et ne déplacez pas une installation enregistrée.
- Les variables facultatives `WORKSHOP_INSTALL_DIR` et `WORKSHOP_DESKTOP_DIR`
  acceptent des chemins absolus. Réutilisez les mêmes réglages à chaque
  opération. `WORKSHOP_NO_LAUNCH=1` empêche la relance après installation.
  `WORKSHOP_NO_BROWSER=1` laisse le navigateur fermé.
- Sur macOS, Linux ou avec le dépôt sans exécutable, installez Node.js 24
  ou ultérieur avec `node:sqlite`. Depuis la racine du paquet, exécutez
  `node Tools/Workshop/Interface/serveur.js`. Laissez ce terminal ouvert.
  Depuis un autre terminal du même dossier, `node demarrer.cjs` affiche
  l’adresse vérifiée. Utilisez les mêmes variables pour les deux commandes.

## Où vont les données ?

| Mode | Données et destinataires |
| --- | --- |
| Local, par défaut | Le serveur écoute sur la boucle locale. Les tâches, notes, identités, journaux et exports sont enregistrés notamment sous `Tools/Workshop/data/` (dont `taches.db`). Le navigateur peut conserver des préférences et sessions pour cette origine. Réservez l’accès à votre session système aux personnes de confiance. |
| Réseau local, sur demande | Les utilisateurs autorisés accèdent à la même instance et à ses contenus depuis leurs appareils. Protégez le fichier d’accès, la clé privée et les sauvegardes par les permissions du système. |
| Agent externe ou CLI | Les consignes, tâches et fichiers transmis dépendent de l’agent et des droits accordés. Vérifiez ses autorisations, destinataires, coûts, lieux et durées de conservation avant de lui confier du contenu. |
| Observation des CLI | L’édition publique ne lit pas les lignes de commande des autres processus. Le suivi repose sur les prises et les contacts avec le serveur. |
| Webhook | L’inscription seule ne déclenche aucun envoi automatique. Le propriétaire confirme le projet, le destinataire et le niveau de détail au démarrage. Les clés restent sous `.keys/webhooks/`. Protégez ce dossier et révoquez les secrets chez le destinataire avant une restauration ou une cession. |

Sur un appareil partagé, vérifiez aussi les brouillons non envoyés que le
navigateur pourrait restaurer. Fermez les onglets et effacez les données du
site sur chaque appareil avant de céder l’accès.

### Autoriser un envoi automatique

1. Dans le dossier du paquet, exécutez
   `node Tools/Workshop/Core/genie.js connexions --projet workshop`.
   Sur Windows, vous pouvez remplacer `node` par `.\runtime\node.exe`.
   La commande affiche les destinataires configurés, les champs envoyés et
   les choix possibles. Elle n’envoie rien. Comparez le domaine affiché et
   l’adresse complète dans le fichier local. Le chemin et les clés restent privés.
2. Choisissez **signal** pour envoyer les identifiants du travail, de la
   réservation et des éventuels rappels. Le destinataire peut ensuite
   consulter le tableau avec sa propre clé. **contenu** lui transmet aussi
   les consignes, les détails et parfois des chemins privés. **cli** permet
   au programme local configuré de traiter ces informations avec son modèle.
   Vérifiez les droits sur les fichiers, le coût et les conditions de
   conservation. Un destinataire équipé de sa propre clé conserve les
   droits de cette clé indépendamment des notifications.
3. Pour donner votre accord, copiez la valeur complète du champ `accord`
   choisi dans la variable de processus `WORKSHOP_ENVOIS` avant de lancer le
   serveur. Exemple PowerShell avec une valeur à remplacer par la vôtre
   `$env:WORKSHOP_ENVOIS = 'signal-…'`. Séparez plusieurs valeurs par
   des virgules. En présence des deux modes webhook, le signal prime.
   Relancez la commande de l’étape 1 pour vérifier le champ `autorise`.
4. Cet accord permet les réveils et relances automatiques de ce projet
   pendant cette session du serveur. Une nouvelle adresse, un nouveau
   modèle ou un autre projet demandent un nouvel accord. Pour arrêter les
   prochains envois, arrêtez le serveur, retirez la valeur et relancez-le.
   Révoquez aussi les accès des agents qui ne doivent plus lire le tableau.
   Les envois déjà reçus restent chez le destinataire. Les conflits globaux
   et demandes sans projet ne sont pas envoyés automatiquement.

### Partage sur le réseau local

Gardez le mode local sauf besoin explicite.

1. Choisissez pour `WORKSHOP_ACCES_FICHIER` le chemin absolu d’un fichier
   privé hors du paquet. Dans ce même terminal, à la racine du paquet,
   exécutez `node Tools/Workshop/Interface/acces-atelier.js --configurer`.
   Utilisez `.\runtime\node.exe` à la place de `node` avec le ZIP Windows.
   Saisissez le mot de passe deux fois, au moins 15 caractères. La commande
   crée un vérificateur. N’écrivez jamais le mot de passe dans ce fichier
   ni dans les arguments de commande.
2. Définissez `WORKSHOP_TLS_CERT` (chaîne PEM, certificat serveur en premier)
   et `WORKSHOP_TLS_KEY` (clé privée PEM) par des chemins absolus protégés.
   Le certificat doit couvrir **l’adresse IPv4 privée du serveur sur le LAN**
   dans ses adresses IP alternatives. Utilisez cette adresse numérique.
   Un nom DNS arbitraire sera refusé. Configurez la confiance sur chaque
   appareil sans ignorer les avertissements de certificat.
3. Activez `WORKSHOP_LAN=1`, retirez `WORKSHOP_LOCAL_ONLY=1` et relancez
   depuis ce terminal. Ouvrez `https://<IPv4-privée>:<port>` et connectez-vous.
   Pour invalider les sessions, utilisez
   `node Tools/Workshop/Interface/acces-atelier.js --revoquer` avec le même
   fichier d’accès. Pour revenir à la boucle locale, retirez le réglage LAN
   et redémarrez le serveur.

**Webhook.** Choisissez un seul mode par destinataire HTTPS. Utilisez
`{"url":"https://exemple.invalid/reception","secret":"<secret-partagé>"}`
pour HMAC ou `{"url":"https://exemple.invalid/reception","cle":"<clé-porteuse>"}`
pour une clé porteuse. Le destinataire doit vérifier le mode choisi.
Aucune clé réelle ne doit apparaître dans une tâche, une URL ou un dépôt.

## Sauvegarde, migration et retrait

Serveur arrêté, sauvegardez ensemble le dossier de données complet, ses
fichiers SQLite annexes, les exports, les pièces jointes et, s’ils existent,
`Tools/Workshop/Interface/data/`, `Tools/Workshop/Workspace/`, `Databases/`,
`Tools/Workshop/Core/langue/choix.json`, `workshop.json` et `.keys/`.
Incluez les emplacements personnalisés. Gardez cette copie privée. Pour
migrer un essai portable, restaurez un seul profil complet dans une
installation vierge arrêtée. Vérifiez les connecteurs avant de redémarrer.
Ne fusionnez pas deux bases ou deux trousseaux.

**Desinstaller.bat** demande confirmation et retire uniquement le programme
enregistré et son raccourci. Une réponse vide annule. La confirmation
`WORKSHOP_UNINSTALL_YES=1` conserve aussi les données. Un fichier du programme
modifié ou verrouillé interrompt le retrait. Pour supprimer également vos
données, vérifiez séparément le contenu restant, révoquez les accès, puis
effacez les dossiers personnels choisis et les données du site. Traitez les
sauvegardes, les appareils et les copies chez des tiers séparément. Fixez
une durée de conservation adaptée et convenez des modalités d’accès,
de correction et d’effacement avant de partager des données d’autrui.

## Périmètre et licence

Cette édition propose le tableau Workshop et ses agents. Les extensions
du studio et la chaîne d’import 3D complète ne sont pas livrées.
`node verifier.cjs` contrôle le programme hors ligne. Pour le ZIP Windows
extrait, utilisez `node verifier.cjs --archive` pour exiger aussi le runtime.
Les empreintes détectent des différences avec le manifeste fourni, sans
authentifier l’éditeur.

Consultez la [licence PolyForm Noncommercial 1.0.0](LICENSE) et les
[notices des composants](NOTICES.md). Pour un usage commercial envisagé,
demandez à Prophétie Production une autorisation adaptée avant utilisation.
Pour une redistribution autorisée, joignez les conditions, les mentions
obligatoires et les notices des composants. Vérifiez séparément les droits
sur les contenus, les services connectés et les obligations applicables à
votre activité et aux personnes concernées.

Images and icons of the Workshop and the Launcher: Created with Grok.
