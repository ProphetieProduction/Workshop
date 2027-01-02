'use strict';
// Traduction de l'interface du Launcher. La langue vient du serveur (installateur, sinon Windows).
(() => {
  const langue = document.documentElement.dataset.langue || 'en';
  if (langue !== 'fr') return;
  document.documentElement.lang = 'fr';
  const fr = {
    'Prophecy Engine · Tool library': "Prophecy Engine · Bibliothèque d'outils",
    'Prophecy Engine · Studio settings': 'Prophecy Engine · Réglages du studio',
    'Tool library': "Bibliothèque d'outils",
    'Refresh inventory': "Actualiser la liste",
    'Active studio': 'Studio actif',
    'Loading…': 'Chargement…',
    'Studio settings': 'Réglages du studio',
    'Browse tools': 'Parcourir les outils',
    'Open on your tablet / phone': 'Ouvrir sur ta tablette ou ton téléphone',
    'Local session': 'Session locale',
    'Home network': 'Réseau domestique',
    'Open studio': 'Ouvrir un studio',
    'New studio': 'Nouveau studio',
    'Rename studio': 'Renommer le studio',
    'Studio locations': 'Emplacements du studio',
    'Find folders together': 'Trouver les dossiers ensemble',
    'Refresh locations': 'Actualiser les emplacements',
    'Click a connected folder to open it in Explorer. Changing a connection leaves your files in place.': "Clique sur un dossier connecté pour l'ouvrir dans l'Explorateur. Changer une connexion laisse tes fichiers en place.",
    'Updates (': 'Mises à jour (',
    'Check for new versions of Prophecy Engine. Your studio and settings are always kept.': 'Vérifie si une nouvelle version de Prophecy Engine existe. Ton studio et tes réglages sont toujours conservés.',
    'Check for updates': 'Vérifier les mises à jour',
    'Install update': 'Installer la mise à jour',
    'Search tools': 'Chercher un outil',
    'Search tools or tasks…': 'Cherche un outil ou une tâche…',
    'Availability': 'Disponibilité',
    'All statuses': 'Tous les états',
    'Available': 'Disponible',
    'Unavailable': 'Indisponible',
    'All tools': 'Tous les outils',
    'World building': 'Création de mondes',
    'Characters': 'Personnages',
    'Gameplay': 'Jouabilité',
    'Audio': 'Audio',
    'Production': 'Production',
    'Categories': 'Catégories',
    'Studio kits · Unreal and Unity': 'Kits du studio · Unreal et Unity',
    'Close the editor and choose a project root to install. Unreal updates the primary Build.cs and saves the original. Choose an empty folder to copy files only.': "Ferme l'éditeur et choisis la racine d'un projet pour installer. Unreal met à jour le Build.cs principal et garde l'original. Choisis un dossier vide pour seulement copier les fichiers.",
    'Import handoff': 'Importer un transfert',
    'Asset libraries': "Bibliothèques d'assets",
    'Connect a folder on this computer to make its assets available to your tools. Disconnecting leaves the files in place.': "Connecte un dossier de cet ordinateur pour rendre ses assets disponibles à tes outils. Le déconnecter laisse les fichiers en place.",
    'Connect folder': 'Connecter un dossier',
    'Capabilities': 'Capacités',
    'Tools': 'Outils',
    'Clear filters': 'Effacer les filtres',
    'Close': 'Fermer',
    'Cancel': 'Annuler',
    'Connect your device to the same Wi-Fi network as this computer, then scan the QR code or enter the address in its browser.': "Connecte ton appareil au même réseau Wi-Fi que cet ordinateur, puis scanne le code QR ou entre l'adresse dans son navigateur.",
    'In Safari, tap Share, then Add to Home Screen to open Prophecy Engine as an app.': "Dans Safari, touche Partager, puis Sur l'écran d'accueil pour ouvrir Prophecy Engine comme une app.",
    'Welcome to Prophecy Engine': 'Bienvenue dans Prophecy Engine',
    'Choose where to create your studio folder. Prophecy Engine will create ': "Choisis où créer ton dossier de studio. Prophecy Engine va créer ",
    ', ': ', ',
    ', and ': ' et ',
    ' inside it.': " dedans.",
    'Studio name': 'Nom du studio',
    'Location: ': 'Emplacement : ',
    'Choose another folder…': 'Choisir un autre dossier…',
    'Skip for now': "Passer pour l'instant",
    'Create my studio': 'Créer mon studio',
    'Open': 'Ouvrir',
    'Open locally': 'Ouvrir sur ce PC',
    'Open in browser': 'Ouvrir dans le navigateur',
    'PC only': 'PC seulement',
    'Open browser workspace': "Ouvrir l'espace de travail dans le navigateur",
    'No tools match these filters.': 'Aucun outil ne correspond à ces filtres.',
    'This tool runs on the studio PC. Open it from the Launcher on that computer.': "Cet outil fonctionne sur le PC du studio. Ouvre-le depuis le Launcher de cet ordinateur.",
    'Checking capabilities…': 'Vérification des capacités…',
    'Could not check capabilities.': 'Impossible de vérifier les capacités.',
    'Choose a folder. Files will be verified before installation…': "Choisis un dossier. Les fichiers seront vérifiés avant l'installation…",
    'Cancelled.': 'Annulé.',
    'Kits imported.': 'Kits importés.',
    'Download': 'Télécharger',
    'Install…': 'Installer…',
    'Select the folder containing Handoff.json to add studio kits.': 'Choisis le dossier qui contient Handoff.json pour ajouter des kits du studio.',
    'Choose a folder on this computer…': 'Choisis un dossier sur cet ordinateur…',
    'Disconnect': 'Déconnecter',
    'No folders connected.': 'Aucun dossier connecté.',
    'Checking local tools…': 'Vérification des outils locaux…',
    'Main installation': 'Installation principale',
    'Local notes · Main roster': 'Notes locales · liste principale',
    'Workshop service': 'Service Workshop',
    'Checking for updates…': 'Vérification des mises à jour…',
    'Downloading, verifying and installing update… The Launcher will restart automatically.': 'Téléchargement, vérification et installation de la mise à jour… Le Launcher va redémarrer tout seul.',
    'Approved assets and revisions': 'Assets approuvés et révisions',
    'References, rules and templates': 'Références, règles et modèles',
    'Games, episodes and publications': 'Jeux, épisodes et publications',
    'Project registry, tasks and studio history': 'Registre des projets, tâches et historique du studio',
    'Studio name': 'Nom du studio',
    'This changes the name in the Launcher. Your folders keep their names.': 'Ça change le nom dans le Launcher. Tes dossiers gardent leur nom.',
    'Review the folders found on this computer. You can connect the rest later.': 'Vérifie les dossiers trouvés sur cet ordinateur. Tu pourras connecter les autres plus tard.',
    'Start with four optional locations. You can connect them when you need them.': 'Commence avec quatre emplacements facultatifs. Tu pourras les connecter quand tu en auras besoin.',
    'Rename': 'Renommer',
    'Create studio': 'Créer le studio',
    'Connect studio folders': 'Connecter les dossiers du studio',
    'Only the locations shown here will change. Existing files stay where they are.': 'Seuls les emplacements montrés ici vont changer. Les fichiers existants restent où ils sont.',
    'Connect': 'Connecter',
    'Remove profile': 'Retirer le profil',
    'Show in Explorer': "Afficher dans l'Explorateur",
    'Choose a folder when needed': 'Choisis un dossier au besoin',
    'Connected': 'Connecté',
    'Not set': 'Non défini',
    'Change': 'Changer',
    'Reconnect': 'Reconnecter',
    'Studio PC': 'PC du studio',
    'This computer': 'Cet ordinateur',
    'Allow your tablet and phone to open the Launcher on your home network. Windows will ask for firewall permission.': "Permets à ta tablette et à ton téléphone d'ouvrir le Launcher sur ton réseau domestique. Windows va demander l'autorisation du pare-feu.",
    'Start with Windows': 'Démarrer avec Windows',
    'Open Prophecy Engine in the background when you sign in to Windows.': "Ouvre Prophecy Engine en arrière-plan quand tu ouvres ta session Windows.",
    'Available when Prophecy Engine is installed on Windows.': 'Disponible quand Prophecy Engine est installé sur Windows.',
    'Allow the Windows request to turn on home network access…': "Accepte la demande de Windows pour activer l'accès au réseau domestique…",
    'Could not read the settings.': 'Impossible de lire les réglages.',
    'Could not change the settings.': 'Impossible de changer les réglages.',
    'Looking for this computer on your home network…': 'Recherche de cet ordinateur sur ton réseau domestique…',
    'Your tablet and phone can open the Launcher on your home network.': "Ta tablette et ton téléphone peuvent ouvrir le Launcher sur ton réseau domestique.",
    'Home network access is off. Turn it on to show the QR code and open the Launcher on your tablet or phone. Windows will ask for firewall permission.': "L'accès au réseau domestique est désactivé. Active-le pour afficher le code QR et ouvrir le Launcher sur ta tablette ou ton téléphone. Windows va demander l'autorisation du pare-feu.",
    'No home-network address found. Connect this computer to your Wi-Fi or Ethernet network, then open this panel again.': "Aucune adresse de réseau domestique trouvée. Connecte cet ordinateur à ton réseau Wi-Fi ou Ethernet, puis rouvre ce panneau.",
    'Make sure your Windows Wi-Fi or Ethernet network is set to Private (Settings → Network & Internet → Properties → Private), and allow Prophecy Engine through Windows Defender Firewall on Private networks.': "Vérifie que ton réseau Wi-Fi ou Ethernet Windows est réglé sur Privé (Paramètres → Réseau et Internet → Propriétés → Privé), et autorise Prophecy Engine dans le pare-feu Windows Defender sur les réseaux privés.",
    'Page will not load on your tablet or phone?': 'La page ne se charge pas sur ta tablette ou ton téléphone ?',
    'Could not get the home-network address. Close this panel and try again.': "Impossible d'obtenir l'adresse du réseau domestique. Ferme ce panneau et réessaie.",
    'Could not open folder picker.': "Impossible d'ouvrir le sélecteur de dossier.",
    'Could not create studio.': 'Impossible de créer le studio.',
    'Open a tool': 'Ouvrir un outil',
    'Enabled': 'Activé',
    'Disabled': 'Désactivé',
    'Workshop reachable. Agent availability is not verified.': "Workshop joignable. La disponibilité des agents n'est pas vérifiée.",
    'Workshop is offline.': 'Workshop est hors ligne.',
    // Descriptions des outils
    'Plan a project, brief one step and review its evidence.': 'Planifie un projet, prépare une étape et vérifie ses preuves.',
    'Design equipment and test weapon concepts.': "Conçois de l'équipement et teste des concepts d'armes.",
    'Explore visual direction, colors and references.': 'Explore la direction visuelle, les couleurs et les références.',
    'Listen to two takes of the same line and record a preference.': 'Écoute deux prises de la même réplique et note ta préférence.',
    'Build and compare hairstyles for a character.': 'Crée et compare des coiffures pour un personnage.',
    'Match performers to a role and explain your recommendation.': 'Associe des interprètes à un rôle et explique ta recommandation.',
    'Create and fit clothes, hair, wigs and accessories.': 'Crée et ajuste des vêtements, des cheveux, des perruques et des accessoires.',
    'Prototype visual effects for gameplay.': 'Prototype des effets visuels pour le jeu.',
    'Build props and inspect mechanical parts.': 'Construis des accessoires et inspecte des pièces mécaniques.',
    'Configure vehicles and inspect their fit.': 'Configure des véhicules et vérifie leur ajustement.',
    'Organize music and work with audio cues.': 'Organise la musique et travaille les repères audio.',
    'Plan spaces and preview playable layouts.': 'Planifie des espaces et prévisualise des niveaux jouables.',
    'Shortlist references for a project and keep private notes.': 'Présélectionne des références pour un projet et garde des notes privées.',
    'Compare outfit fit across poses and record clipping.': "Compare l'ajustement des tenues selon les poses et note les traversées.",
    'Test who knows a secret and how a choice changes a quest.': 'Teste qui connaît un secret et comment un choix change une quête.',
    'Practise combat in the Dojo, test movement and repair animations.': 'Entraîne-toi au combat dans le Dojo, teste les mouvements et répare les animations.',
    'Build a character and define their identity for the cast.': 'Construis un personnage et définis son identité pour la distribution.',
    'Rehearse a scene beat by beat from a chosen viewpoint.': "Répète une scène temps par temps depuis un point de vue choisi.",
    'Classify studio assets and review revisions for production.': 'Classe les assets du studio et vérifie les révisions pour la production.',
    'Direct voices, dialogue and retakes for a scene.': 'Dirige les voix, les dialogues et les reprises pour une scène.',
    'Coordinate projects, tasks and reviews.': 'Coordonne les projets, les tâches et les révisions.'
  };
  const motifs = [
    [/^(\d+) of (\d+)$/, '$1 sur $2'],
    [/^(\d+) of (\d+) local operations installed\.$/, '$1 opérations locales installées sur $2.'],
    [/^(\d+) of 4 locations connected$/, '$1 emplacements connectés sur 4'],
    [/^(.+) opened locally\.$/, '$1 ouvert sur ce PC.'],
    [/^Opening (.+)…$/, 'Ouverture de $1…'],
    [/^Could not refresh tools\. ?(.*)$/, "Impossible d'actualiser les outils. $1"],
    [/^Disconnect (.+)$/, 'Déconnecter $1'],
    [/^Disconnect (.+)\?$/, 'Déconnecter $1 ?'],
    [/^(.+) will forget this location\. All files stay on disk\.$/, "$1 va oublier cet emplacement. Tous les fichiers restent sur le disque."],
    [/^Connect (.+)$/, 'Connecter $1'],
    [/^Remove (.+)\?$/, 'Retirer $1 ?'],
    [/^Only this Launcher profile will be removed\. All files stay on disk\.$/, 'Seul ce profil du Launcher sera retiré. Tous les fichiers restent sur le disque.'],
    [/^(?:(.+) )?unavailable\. Reconnect the drive and refresh, or choose another folder\.$/, (m, a) => (a ? a + ' ' : '') + 'indisponible. Rebranche le lecteur et actualise, ou choisis un autre dossier.'],
    [/^Show (.+) in Explorer$/, "Afficher $1 dans l'Explorateur"],
    [/^(Change|Reconnect|Connect) (Catalog|Sources|Productions|Databases|studio)$/, (m, a, b) => fr[a] + ' ' + b],
    [/^Version (.+) is available \(current: (.+)\)\. ?(.*)$/, 'La version $1 est disponible (actuelle : $2). $3'],
    [/^You are up to date \((.+)\)\.$/, 'Tu as la dernière version ($1).'],
    [/^Restarting with version (.+)…$/, 'Redémarrage avec la version $1…'],
    [/^Update check unavailable: ?(.*)$/, 'Vérification des mises à jour indisponible : $1'],
    [/^Update failed: ?(.*)$/, 'La mise à jour a échoué : $1'],
    [/^Previous update to (.+) did not start and was rolled back to (.+)\.$/, "La mise à jour vers $1 n'a pas démarré et la version $2 a été remise."],
    [/^Verified (\d+) files in (.+)\. ?(.*)$/, '$1 fichiers vérifiés dans $2. $3'],
    [/^Revision (.+) · (.+) MB$/, 'Révision $1 · $2 Mo'],
    [/^QR code for (.+)$/, 'Code QR pour $1'],
    [/^(.+) · Open browser workspace$/, "$1 · Ouvrir l'espace de travail dans le navigateur"],
    [/^(.+) · Browser workspace$/, "$1 · Espace de travail dans le navigateur"]
  ];
  const frTrim = {};
  for (const k of Object.keys(fr)) { const kt = k.trim(); if (!(kt in frTrim)) frTrim[kt] = fr[k].trim(); }
  function traduire(texte) {
    if (!texte) return texte;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(texte);
    const coeur = m[2];
    if (!coeur) return texte;
    if (Object.hasOwn(frTrim, coeur)) return m[1] + frTrim[coeur] + m[3];
    for (const [rx, rep] of motifs) {
      if (rx.test(coeur)) return m[1] + (typeof rep === 'function' ? coeur.replace(rx, rep) : coeur.replace(rx, rep)) + m[3];
    }
    // Phrases composées : « a · Enabled · b »
    if (coeur.includes(' · ')) {
      const parts = coeur.split(' · ');
      const traduites = parts.map(p => Object.hasOwn(frTrim, p.trim()) ? frTrim[p.trim()] : p);
      if (traduites.some((p, i) => p !== parts[i])) return m[1] + traduites.join(' · ') + m[3];
    }
    return texte;
  }
  const ATTRS = ['title', 'aria-label', 'placeholder'];
  function traiter(noeud) {
    if (noeud.nodeType === Node.TEXT_NODE) {
      const t = traduire(noeud.nodeValue);
      if (t !== noeud.nodeValue) noeud.nodeValue = t;
      return;
    }
    if (noeud.nodeType !== Node.ELEMENT_NODE && noeud.nodeType !== Node.DOCUMENT_NODE) return;
    if (noeud.nodeType === Node.ELEMENT_NODE) {
      for (const a of ATTRS) if (noeud.hasAttribute(a)) {
        const v = noeud.getAttribute(a), t = traduire(v);
        if (t !== v) noeud.setAttribute(a, t);
      }
    }
    for (const enfant of noeud.childNodes) traiter(enfant);
  }
  const observateur = new MutationObserver(liste => {
    for (const m of liste) {
      if (m.type === 'characterData') traiter(m.target);
      else if (m.type === 'attributes') traiter(m.target);
      else for (const n of m.addedNodes) traiter(n);
    }
    if (document.title) { const t = traduire(document.title); if (t !== document.title) document.title = t; }
  });
  observateur.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  traiter(document.documentElement);
  const titre = traduire(document.title);
  if (titre !== document.title) document.title = titre;
})();
