// Disposition NEUTRE du grand bureau du Workshop : un exemple générique, avec des rôles (chargé, spécialiste, ouvrier), aucun nom de bot.
// Une installation met sa propre disposition dans Database/Taches/postes.js (hors git) ; accueil/postes-fichier.js choisit le fichier servi et lu.
// UN SEUL fichier de données : positions, couleurs, bots et outils liés. Aucun code à toucher pour remplacer un placeholder :
//   - « asset » d'un objet ou d'un poste : chemin d'une image servie par l'accueil (ex. "/assets/poste_babillard.png") qui remplace le dessin.
// Noms et rôles des bots : PAS ici (T-000760). Ils se lisent dans la table bots de taches.db ; l'Accueil les ajoute quand il sert ce fichier (noms-bots.js).
// Coordonnées : monde de 3600 × 1800 (≈ 3 × 2 écrans). x, y = point au sol du poste ; dx, dy = décalage d'un objet ou du bot.
// Outils (champ « outil ») : babillard, jeu, catalogue, chantier, soulforge, crazythreads, perfectmotion, voiceforge, jukebox.
// Actions (champ « action ») : wishlist, classeur, aide, vue (vue d'ensemble).
// Têtes (logo géométrique) : tete = cercle, carre, triangle, losange, hexagone, octogone, etoile, oeil, anneau, goutte, cube.
window.POSTES = {
  monde: { largeur: 3600, hauteur: 1800, depart: 'accueil' },

  couches: { fond: null, postes: [], personnages: [] },

  musique: { volume: 0.25, fondu: 3, pistes: [] },

  zones: [
    { id: 'accueil', x: 70, y: 70, l: 520, h: 640, titre: "Le Workshop", rythme: true,
      liens: [
        { etiquette: 'Wishlist commune', icone: '📋', action: 'wishlist' },
        { etiquette: 'Classeur et archives', icone: '🗄️', action: 'classeur' },
        { etiquette: 'Le jeu', icone: '🎮', outil: 'jeu' },
        { etiquette: "Vue d'ensemble", icone: '🗺️', action: 'vue' },
        { etiquette: 'Aide', icone: '❔', action: 'aide' },
      ] },
    { id: 'outils', x: 3010, y: 1180, l: 520, h: 560, ancre: 'bas-droite', titre: 'Outils',
      liens: [
        { etiquette: 'Babillard', icone: '📌', outil: 'babillard' },
        { etiquette: 'Chantier des personnages', icone: '🏗️', outil: 'chantier' },
        { etiquette: 'Catalogue', icone: '🗂️', outil: 'catalogue' },
        { etiquette: 'SoulForge', icone: '🔥', outil: 'soulforge' },
        { etiquette: 'Crazy Threads', icone: '🧵', outil: 'crazythreads' },
        { etiquette: 'Perfect Motion', icone: '🎬', outil: 'perfectmotion' },
        { etiquette: 'Voice Forge', icone: '🎙️', outil: 'voiceforge' },
        { etiquette: 'Jukebox', icone: '🎵', outil: 'jukebox' },
      ] },
  ],

  postes: [
    { id: 'accueil', nom: 'Accueil', x: 1800, y: 700, sol: '#cfe7e2',
      bot: { cle: 'accueil', tete: 'anneau', couleur: '#3fa9f5', detail: '#e8fbff', dx: -175, dy: 40, assis: true },
      objets: [ { type: 'babillard', outil: 'babillard', etiquette: 'Babillard', dx: 120, dy: -10 } ] },

    { id: 'charge', nom: 'Chargé de projet', x: 1100, y: 1000, sol: '#f3d9a4',
      bot: { cle: 'charge', tete: 'oeil', couleur: '#ff7ab0', detail: '#fffaf0', dx: 120, dy: 40 },
      objets: [ { type: 'postit-arbo', action: 'arborescence', etiquette: 'Arborescence (structure réelle, lecture seule)', sansEtiquette: true, dx: -50, dy: -10, z: 1 } ] },

    { id: 'specialiste', nom: 'Spécialiste', x: 2500, y: 1000, sol: '#e8d3b0',
      bot: { cle: 'specialiste', tete: 'carre', couleur: '#6fd3a8', detail: '#2f6f5a', dx: -205, dy: 40, assis: true },
      objets: [ { type: 'multi-ecrans', dx: 30, dy: 0, etiquette: 'Écrans' } ] },

    { id: 'ouvrier', nom: 'Ouvrier', x: 1800, y: 1350, sol: '#d9c6e8',
      bot: { cle: 'ouvrier', tete: 'triangle', couleur: '#ff9d4d', detail: '#2b2b4a', dx: -230, dy: 44, assis: true },
      objets: [ { type: 'borne', outil: 'jeu', etiquette: 'Jouer au jeu', dx: 215, dy: 40 } ] },

    { id: 'catalogue', nom: 'Catalogue', x: 640, y: 930, sol: '#dfe8c4',
      objets: [ { type: 'bac', outil: 'catalogue', etiquette: 'Catalogue', dx: 0, dy: 0 } ] },

    { id: 'son', nom: 'Coin son', x: 2900, y: 1400, sol: '#c9dcf5',
      objets: [ { type: 'jukebox', outil: 'jukebox', etiquette: 'Jukebox', dx: 110, dy: 0 },
                { type: 'micro', outil: 'voiceforge', etiquette: 'Voice Forge', dx: -110, dy: 10 } ] },

    { id: 'plateau', nom: 'Plateau de tournage', x: 2870, y: 600, sol: '#e2e2e2',
      objets: [ { type: 'camera', outil: 'perfectmotion', etiquette: 'Perfect Motion', dx: 0, dy: 0 } ] },
  ],

  botsConnus: [],

  itinerants: [],
};
