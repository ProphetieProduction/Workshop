// Les verbes communs à tous les outils du Workshop sur un objet du catalogue (Proprietaire, 23 nov. 2026 ; ARCHITECTURE.md).
// Une seule pièce, pour que le Catalogue, Perfect Motion, Voice Forge, SoulForge… aient les mêmes gestes et le même sens.
//
//   correctif({ outil, cible, nom, note, pour, projet })  -> demande à un bot : une TÂCHE directe, liée à l'objet
//                                                            par la table cibles de taches.db, jusqu’au verdict. Rien n'est écrit dans la fiche de l'objet.
//   annulerCorrectif({ id, resultat, cible, outil })     -> Proprietaire se ravise : tâche neuve jetée ; tâche existante (fusion, ajout) :
//                                                            une note « annulé » et le lien retiré ; question : lien retiré.
//   correctifs(prefixe)                                   -> { <cible>: [{ tache, sorte, etat, titre, pour, outil }] } en cours (pour = adresse : rôle ou palier)
//   cibleDe(abs)                                          -> chemin relatif à Grok_Engine, en « / » (la clé des liens)
// Enregistrer (remplacer, l'ancienne version gardée), Enregistrer sous / Créer à partir de, Nouveau : arrivent avec les ateliers qui
// modifient un objet (Perfect Motion d'abord). Supprimer : chaque outil garde sa corbeille (Windows pour un dossier d'article).
'use strict';
const path = require('path');
const fs = require('fs');
const T = () => require('./taches.js');
const V = () => require('./validation.js');

const ENGINE = require('./chemins.js').ENGINE;
const err = (m, s) => Object.assign(new Error(m), { statut: s || 400 });
function cibleDe(abs) {
  const a = path.resolve(ENGINE, String(abs || '')), rel = path.relative(ENGINE, a); // un chemin relatif est pris sous Grok_Engine
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return a.replace(/\\/g, '/'); // hors de Grok_Engine (catalogue libre) : le chemin complet
  return rel.split(path.sep).join('/');
}

// Une correction vise un objet connu. Aucun rapprochement par similarité de titre.
function correctif(c = {}) {
  if (!String(c.cible || '').trim()) throw err('cible requise');
  const cible = cibleDe(c.cible), outil = String(c.outil || '').trim(), note = String(c.note || '').trim();
  if (!note || !outil) throw err('outil et note requis');
  const B = T();
  return B.enLot(() => {
    const db = B.ouvrir(), projets = require('./projets.js');
    const projet = c.projet || projets.duChemin(db,path.resolve(ENGINE,cible))?.cle || projets.resoudre(db,'grok-engine');
    if (!projet) throw err('Projet de correction inconnu');
    const role = V().responsableDe(outil);
    const pour = c.pour || (role && db.prepare('SELECT 1 FROM bots WHERE actif=1 AND role=?').get(role) ? role : undefined);
    const action = c.genre === 'finition' ? 'Finition de' : 'Corriger';
    const titre = action + ' « ' + (c.nom || path.basename(cible)) + ' » (' + outil + ') : ' + note;
    const details = 'Cible : ' + cible + '\n' + note;
    // Tout outil qui corrige un article Fabrication hérite du même contrat.
    let livrable=c.livrable;
    const article=path.resolve(ENGINE,cible);
    if (!livrable && fs.existsSync(article) && fs.statSync(article).isDirectory()) {
      const cat=require('./catalogue.js'), fiche=cat.fichePath(article);
      if (fs.existsSync(fiche) && require('./finitions.js').fabrication(cat.lireFiche(fiche))) livrable='fabrication';
    }
    const actifs = correctifs(cible)[cible] || [];
    const t = B.ajouter({ titre, details, demandeur:'proprietaire', source:'atelier', projet, pour, unique:true, livrable });
    const deja = actifs.some(a=>a.tache===t.id);
    if (!deja) B.lierCible(t.id,cible,outil);
    return { resultat:deja?'existante':'nouvelle', id:t.id, tache:t.id, cible, pour:t.role || t.palier,
      phrase:'En traitement · ' + t.id };
  });
}

function annulerCorrectif(c) {
  c = c || {};
  const B = T(), cible = cibleDe(c.cible), outil = String(c.outil || 'le Workshop');
  if (!c.tache) throw err('rien à annuler');
  if (c.resultat === 'existante') return {ok:true,tache:c.tache};
  return B.enLot(() => {
    const liens = correctifs(cible)[cible] || [];
    if (!liens.some(l=>l.tache===c.tache && l.outil===outil)) throw err('Correctif sans lien actif avec cet objet',409);
    if (c.resultat === 'nouvelle') {
      if (B.voir(c.tache).tache.etat !== require('./etats.js').TACHE.ENVOYEE)
        throw err('Correctif déjà pris en charge',409);
      B.changer(c.tache, 'jeter', 'atelier', 'Proprietaire a annulé ce correctif dans ' + outil);
    } else if (c.resultat !== 'question') B.noter(c.tache, 'atelier', 'Proprietaire a annulé sa demande sur ' + cible + ' (' + outil + ')');
    B.retirerCible(c.tache, cible);
    return { ok: true, tache: c.tache };
  });
}

function correctifs(prefixe) { return T().ciblesOuvertes(prefixe ? cibleDe(prefixe) : ''); }

module.exports = { correctif, annulerCorrectif, correctifs, cibleDe, ENGINE };
