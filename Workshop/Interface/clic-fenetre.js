// Décision : que faire d'un toucher quand une fenêtre de l'Accueil est ouverte.
// Sans DOM obligatoire : les tests passent un getElement et des cibles factices.
// 'libre'    : aucune fenêtre, le toucher suit son chemin normal
// 'dans'     : toucher dans la fenêtre ouverte (elle garde le clic)
// 'controle' : bouton fixe (mute, soleil, en-tête, menus, wishlist…) : il reste utilisable
// 'fermer'   : toucher dehors : on ferme seulement, on n'ouvre pas ce qui est dessous
'use strict';
(function (racine) {
  const ORDRE_FENETRES = ['jukeboxPanneau', 'carteSouhait', 'bulle', 'visionneuse', 'mur', 'classeur', 'arbre']; // mur : page unique du Babillard
  const SELECTEUR_HUD = '#coinActions, #centreHaut, #menusScene, #gardeEcran';

  function decision(o) {
    if (!o || !o.fenetre) return 'libre';
    if (o.dansFenetre) return 'dans';
    if (o.controleFixe) return 'controle';
    return 'fermer';
  }

  function fenetreDuDessus(getEl) {
    const get = getEl || function (id) {
      return (typeof document !== 'undefined' && document.getElementById) ? document.getElementById(id) : null;
    };
    for (let i = 0; i < ORDRE_FENETRES.length; i++) {
      const el = get(ORDRE_FENETRES[i]);
      if (el && !el.hidden) return el;
    }
    return null;
  }

  function dansFenetre(cible, fenetre) {
    return !!(fenetre && cible && typeof fenetre.contains === 'function' && fenetre.contains(cible));
  }

  // La wishlist reste utilisable, sauf quand la carte « Ajouter un souhait » est au-dessus (clic dehors = fermer la carte seulement).
  function estControleFixe(cible, fenetre) {
    if (!cible || typeof cible.closest !== 'function') return false;
    if (cible.closest(SELECTEUR_HUD)) return true;
    if (fenetre && fenetre.id === 'carteSouhait') return false;
    return !!cible.closest('#wishlist');
  }

  const api = { decision, fenetreDuDessus, dansFenetre, estControleFixe, ORDRE_FENETRES, SELECTEUR_HUD };
  if (typeof module === 'object' && module.exports) module.exports = api;
  racine.FENETRE_CLIC = api;
})(typeof window !== 'undefined' ? window : typeof global !== 'undefined' ? global : this);
