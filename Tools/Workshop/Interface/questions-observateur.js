// Questions publiées par l'observateur de l'Accueil (conflits).
// Auteur actuel : « Atelier » (valeur déjà écrite dans taches.db). Les anciens noms d'auteur encore présents dans une base sont un réglage de
// l'installation (<config>/observateur.json : { "anciensAuteurs": ["..."] }), défaut vide.
// Fermeture : une question ouverte, sans tâche, dont le contexte ne cite plus aucun conflit encore présent,
// est répondue par le Workshop. Rien n'est publié. Un papier de référence absent ou illisible ne ferme rien.
'use strict';

const AUTEUR_ATELIER = 'Atelier';
const AUTEURS_OBSERVATEUR = new Set([AUTEUR_ATELIER].concat(require('../Core/chemins.js').reglage('observateur', {}).anciensAuteurs || []));
const REPONSE_DISPARU = "Conflit disparu : aucun des conflits cités n'est encore ouvert.";
const RE_ID = /id ([0-9a-f]{12}) \u00b7/g;

function estAuteurObservateur(de) { return AUTEURS_OBSERVATEUR.has(String(de || '')); }

// Ids hexa (12) cités dans le contexte, forme écrite par questionPour : « id <hex> · type ».
function idsCites(contexte) {
  const ids = [], s = String(contexte || '');
  RE_ID.lastIndex = 0;
  let m; while ((m = RE_ID.exec(s))) ids.push(m[1]);
  return ids;
}

// Question de l'observateur que le balayage a le droit de fermer : ouverte, auteur connu, bot atelier, sans tâche.
function questionObservateur(q) {
  return !!q && (!q.etat || q.etat === 'ouverte') && estAuteurObservateur(q.de) && String(q.bot || '').toLowerCase() === 'atelier' && !q.tache;
}

// Celles dont aucun id lu n'est encore dans la liste courante. Sans id lisible : on ne ferme pas.
// referenceOk faux (papier absent ou illisible) : rien. presents : Set ou liste d'ids.
function aFermer(questions, presents, referenceOk) {
  if (!referenceOk) return [];
  const P = presents instanceof Set ? presents : new Set(presents || []);
  const out = [];
  for (const q of questions || []) {
    if (!questionObservateur(q)) continue;
    const ids = idsCites(q.contexte);
    if (!ids.length || ids.some(id => P.has(id))) continue;
    out.push(q);
  }
  return out;
}

// Ferme via la fonction de réponse déjà là (taches.js repondre, qui = atelier). Idempotent : une question déjà répondue est ignorée.
// opt : { questions, conflits (objets {id} ou ids), referenceEtat, repondre(id, texte, qui) }.
// Ne publie rien : seul repondre est appelé, et seulement pour les questions à fermer.
function fermerDisparus(opt) {
  opt = opt || {};
  const presents = (opt.conflits || []).map(c => (c && typeof c === 'object' ? c.id : c)).filter(Boolean);
  const lot = aFermer(opt.questions, presents, opt.referenceEtat === 'ok');
  const fermees = [];
  for (const q of lot) {
    try { opt.repondre(q.id, REPONSE_DISPARU, 'atelier'); fermees.push(q.id); }
    catch (e) { if (!/déjà répondue/.test(String(e && e.message))) throw e; }
  }
  return fermees;
}

module.exports = { AUTEUR_ATELIER, AUTEURS_OBSERVATEUR, REPONSE_DISPARU, estAuteurObservateur, idsCites, questionObservateur, aFermer, fermerDisparus };
