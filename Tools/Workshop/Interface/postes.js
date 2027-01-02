// Disposition par défaut du Workshop : pièce illustrée (1920 × 1080) avec postes génériques, sans nom privé.
// Une installation peut placer sa propre disposition dans Databases/Taches/postes.js (hors git) ; postes-fichier.js choisit le fichier servi.
// Noms et rôles des bots : lus dans la table bots de taches.db et ajoutés au service (noms-bots.js).
'use strict';

window.POSTES = {
  monde: { largeur: 1920, hauteur: 1080, depart: 'bot-01' },

  musique: { volume: 0.25, fondu: 3, pistes: [
    { fichier: '/assets/musique_slow_orbit.mp3', titre: 'Slow Orbit' },
    { fichier: '/assets/musique_cafeteria_late.mp3', titre: 'Cafeteria Late' },
    { fichier: '/assets/musique_dust_in_the_coffee.mp3', titre: 'Dust in the Coffee' },
    { fichier: '/assets/musique_calm.mp3', titre: 'Calm' },
    { fichier: '/assets/musique_chill_synth.mp3', titre: 'Chill Synth' },
  ] },

  scene: {
    toile: [1920, 1080], fond: '/assets/scene_fond.webp', bord: '#16120e',
    ambiance: { pause: 0, veille: 0, normale: 0, marathon: 0, ironman: 0 },
    hochement: { pause: 1.5, veille: 1.8, normale: 1.5, marathon: 1.2, ironman: 0.9 },
    zZz: 2.4,
    ecran: {},
    apparences: ['bot-01','bot-02','bot-03','bot-04','bot-05','bot-06','bot-07','bot-08','bot-09','bot-10','bot-11','bot-12'],
    elements: [
      { id: 'classeur', x: 690, y: 227, l: 236, h: 236, echelle: 0.23, action: 'classeur', etiquette: 'Classeur et archives' },
      { id: 'babillard', x: 1040, y: 122, l: 150, h: 172, dessin: 'babillard', ombre: false, action: 'babillard', etiquette: 'Babillard' },
      { id: 'bot-01', x: 915, y: 297, l: 288, h: 216, echelle: 0.25, bot: {}, libre: true, pivot: [140.7, 87.0], zZz: [130.2, 72.2], bulle: [140.7, 51] },
      { id: 'bot-02', x: 1224, y: 350, l: 300, h: 225, echelle: 0.26, bot: {}, libre: true, pivot: [101.0, 76.0], zZz: [127.1, 52.5], bulle: [101.0, 21] },
      { id: 'bot-03', x: 466, y: 387, l: 300, h: 225, echelle: 0.26, bot: {}, libre: true, pivot: [175.3, 105.0], zZz: [157.1, 82.7], bulle: [175.3, 55] },
      { id: 'bot-04', x: 642, y: 466, l: 346, h: 259, echelle: 0.3, bot: {}, libre: true, pivot: [137.0, 149.0], zZz: [151.8, 124.2], bulle: [137.0, 95] },
      { id: 'bot-05', x: 1442, y: 493, l: 334, h: 251, echelle: 0.29, bot: {}, libre: true, pivot: [115.7, 65.0], zZz: [140.6, 42.3], bulle: [115.7, 3] },
      { id: 'bot-06', x: 1054, y: 496, l: 346, h: 259, echelle: 0.3, bot: {}, libre: true, pivot: [150.8, 98.0], zZz: [177.1, 70.8], bulle: [150.8, 32] },
      { id: 'jukebox', x: 386, y: 398, l: 100, h: 156, dessin: 'jukebox', ombre: false, action: 'jukebox', etiquette: 'Jukebox du bureau' },
      { id: 'bot-07', x: 217, y: 536, l: 334, h: 251, echelle: 0.29, bot: {}, libre: true, pivot: [117.5, 93.0], zZz: [146.0, 65.2], bulle: [117.5, 17] },
      { id: 'rythme', x: 1606, y: 616, l: 215, h: 215, echelle: 0.21, action: 'rythme', etiquette: "Rythme de l'équipe", voyants: { pause: [79.5, 86.5], veille: [84.2, 68.2], normale: [101, 58.5], marathon: [123, 59], ironman: [139.5, 71.2] } },
      { id: 'bot-08', x: 769, y: 614, l: 380, h: 285, echelle: 0.33, bot: {}, libre: true, pivot: [134.4, 126.0], zZz: [165.6, 87.1], bulle: [134.4, 50] },
      { id: 'bot-09', x: 364, y: 654, l: 380, h: 285, echelle: 0.33, bot: {}, libre: true, pivot: [153.9, 139.0], zZz: [176.3, 100.0], bulle: [153.9, 75] },
      { id: 'bot-10', x: 1164, y: 666, l: 380, h: 285, echelle: 0.33, bot: {}, libre: true, pivot: [135.4, 118.0], zZz: [174.8, 108.9], bulle: [135.4, 70] },
      { id: 'bot-11', x: 590, y: 750, l: 415, h: 311, echelle: 0.36, bot: {}, libre: true, pivot: [293.6, 155.0], zZz: [279.0, 109.1], bulle: [293.6, 82] },
      { id: 'bot-12', x: 996, y: 767, l: 415, h: 311, echelle: 0.36, bot: {}, libre: true, pivot: [134.4, 131.0], zZz: [183.3, 107.3], bulle: [134.4, 68] },
    ],
  },

  zones: [
    { id: 'accueil', titre: 'Workshop', rythme: true,
      liens: [
        { etiquette: 'Aide', icone: '❔', action: 'aide' },
        { etiquette: 'Réglages', icone: '⚙️', action: 'launcher-reglages' },
      ] },
    { id: 'outils', titre: 'Outils', liens: [] },
  ],

  postes: [],
  botsConnus: [],
  itinerants: [],
};
