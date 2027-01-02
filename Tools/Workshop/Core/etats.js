// États officiels du Workshop (Proprietaire, 21 nov. 2026, 22 h 04) : LA définition de chaque machine à états, aucune liste ailleurs.
// « Machine à états implicite » (vocabulaire du classeur) : un cycle de vie caché dans des booléens, des chaînes recopiées ou des combinaisons
// de champs. Ici, pour chaque entité : liste FERMÉE des états (code + nom affiché), transitions permises (de -> vers, action, qui),
// alias en français courant (accents et majuscules indifférents ; un alias ambigu est refusé, jamais deviné) ; et les dimensions
// fermées (priorité, types, portée…) qui ne sont pas des états. Les CHECK SQLite et les déclencheurs de transition des bases sont
// GÉNÉRÉS ici ; verifierSchema / verifierBase comparent une base réelle au module.
//
// Module : const ET = require('./etats.js'); ET.TACHE.FINIE, ET.TACHE.OUVERTS, ET.resoudre('tache', 'en attente'),
//          ET.transition('tache', de, vers, qui, { action, responsable }), ET.adresse({ role, palier }), ET.PRIORITE.resoudre('urgent'), ET.check('TACHE')
// CLI    : node Tools/Workshop/Core/etats.js etats [entité] | etat "texte" [--entite e] [--json]   (aussi taches.js et classeur.js)
// Codes  : 0 ok, 2 état / alias inconnu ou ambigu, 4 transition ou acteur refusé.
'use strict';

const gele = o => Object.freeze(o);
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code, statut });
const usage = m => erreur(m, 2, 400);
const refus = m => erreur(m, 4, 409);
// Normalisation des mots : sans accents, minuscules, tirets/apostrophes/espaces confondus (« En-Cours » = « en cours »).
const normaliser = s => String(s === undefined || s === null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9⚡]+/g, ' ').trim();
const constante = code => String(code).toUpperCase().replace(/[^A-Z0-9]+/g, '_');

// ---------- Acteurs ----------
// Acteurs des transitions (données) : qui = noms acceptés. responsable : le bot qui tient la tâche (contexte ctx.responsable :
// taches.pris_par, ou le bot du rôle unique de la tâche, ou un bot du palier qui la reçoit). bot : n'importe quel nom non vide.
// Une tâche ne porte JAMAIS un nom de bot comme destinataire (T-000760) : elle porte un palier ou un rôle unique (PALIER, plus bas).
const ROLES = gele({
  proprietaire:        gele({ nom: 'le propriétaire (ou l\'Accueil en son nom)', qui: gele(['proprietaire', 'atelier']) }),
  genie:        gele({ nom: 'Genie (programme)', qui: gele(['genie']) }),
  classeur:     gele({ nom: 'le Classeur (programme, lancé par n\'importe quel bot)', qui: gele(['classeur']) }),
  import:       gele({ nom: 'import d\'un ancien registre', qui: gele(['import']) }),
  responsable:  gele({ nom: 'le bot qui tient la tâche (pris_par, ou le bot de son rôle ou de son palier)', qui: null }),
  charge:       gele({ nom: 'le chargé du projet de la tâche (rôle charge:<projet>)', qui: null }),
  bot:          gele({ nom: 'n\'importe quel bot', qui: null }),
});
function peut(roles, qui, ctx) {
  qui = normaliser(qui).replace(/ /g, '-'); ctx = ctx || {};
  if (!qui) return false;
  return roles.some(r => r === 'bot' ? true : r === 'responsable' ? !!ctx.responsable && qui === String(ctx.responsable).toLowerCase() : r === 'charge' ? !!ctx.charge && qui === String(ctx.charge).toLowerCase() : ROLES[r].qui.includes(qui));
}
const nomsRoles = roles => roles.map(r => ROLES[r].nom).join(', ');

// ---------- Fabrique d'une entité (états fermés + transitions + alias) ----------
// d : { nom, ou, base?, table?, colonne?, etats: [[code, nom, [alias], { drapeaux }]], initiaux, transitions: [[action, [de], vers|[vers], [roles], { note, commande }]],
//       groupes: { nom: [codes] }, ambigus: { 'mot': [codes] }, message (déclencheur) }
function fabriquer(cle, d) {
  const etats = gele(d.etats.map(([code, nom, alias]) => gele({ code, nom, alias: gele(alias || []) })));
  const codes = gele(etats.map(e => e.code)), connu = c => codes.includes(c);
  const regles = [];
  for (const [action, de, vers, qui, opt] of d.transitions || []) for (const v of [].concat(vers)) {
    for (const x of de.concat(v)) if (!connu(x)) throw new Error('etats.js : ' + cle + ' : état inconnu dans la transition ' + action + ' : ' + x);
    regles.push(gele(Object.assign({ action, de: gele(de.slice()), vers: v, qui: gele(qui.slice()) }, opt || {})));
  }
  const index = new Map(); // mot normalisé -> { etat, via }
  const poser = (mot, etat, via) => { const k = normaliser(mot); if (!k) return; const x = index.get(k); if (x && x.etat !== etat) throw new Error('etats.js : ' + cle + ' : « ' + mot + ' » désigne ' + x.etat + ' et ' + etat + ' (mets-le dans ambigus)'); if (!x) index.set(k, { etat, via }); };
  for (const e of etats) { poser(e.code, e.code, 'code'); poser(e.nom, e.code, 'nom'); }
  for (const e of etats) for (const a of e.alias) poser(a, e.code, 'alias');
  const ambigus = new Map(Object.entries(d.ambigus || {}).map(([m, l]) => { if (index.has(normaliser(m))) throw new Error('etats.js : ' + cle + ' : « ' + m + ' » est à la fois alias et ambigu'); return [normaliser(m), gele(l.slice())]; }));
  const groupes = {};
  for (const [g, l] of Object.entries(d.groupes || {})) { for (const x of l) if (!connu(x)) throw new Error('etats.js : ' + cle + ' : groupe ' + g + ' : ' + x); groupes[g] = gele(l.slice()); }
  const o = { cle, nom: d.nom, ou: d.ou, base: d.base || null, table: d.table || null, colonne: d.colonne || null, vue: d.vue || null,
    etats, codes, initiaux: gele((d.initiaux || []).slice()), transitions: gele(regles), groupes: gele(groupes), message: d.message || null,
    ambigus: gele(Object.fromEntries(ambigus)), _index: index,
    nomDe: c => (etats.find(e => e.code === c) || {}).nom || c,
    connu, depuis: action => gele([...new Set(regles.filter(r => r.action === action).flatMap(r => r.de))]),
    vers: de => gele([...new Set(regles.filter(r => r.de.includes(de)).map(r => r.vers))]) };
  for (const e of etats) o[constante(e.code)] = e.code;
  for (const [g, l] of Object.entries(groupes)) o[constante(g)] = l;
  Object.assign(o, d.extra || {});
  return gele(o);
}

// ---------- Tâche (taches.db, taches.etat) ----------
const BOT_TACHE = ['proprietaire', 'responsable']; // un bot n'avance QUE ses tâches ; le propriétaire, toutes
const OUV = ['envoyee', 'recue', 'en-cours', 'bloquee'];
const TACHE = fabriquer('TACHE', {
  nom: 'tâche', ou: 'taches.db, table taches, colonne etat', base: 'taches', table: 'taches', colonne: 'etat',
  message: 'transition d\'état interdite pour une tâche (noyau/etats.js : node etats.js etats tache)',
  etats: [
    ['envoyee', 'envoyée (à faire)', ['à faire', 'a faire', 'en attente', 'nouvelle', 'pas commencée', 'non commencée', 'à prendre', 'libre', 'todo']],
    ['recue', 'reçue', ['reçue', 'reçu', 'recu', 'vue', 'lue', 'accusée']],
    ['en-cours', 'en cours', ['encours', 'commencée', 'commencé', 'prise', 'pris', 'démarrée', 'en travail', 'au travail', 'cours']],
    ['bloquee', 'bloquée', ['bloqué', 'bloque', 'coincée', 'coincé', 'en panne', 'arrêtée', 'suspendue']],
    ['finie', 'finie (à valider par Proprietaire)', ['fini', 'finie', 'terminée', 'terminé', 'termine', 'à valider', 'livrée', 'livré', 'prête', 'done']],
    ['validee', 'validée', ['validé', 'approuvée', 'approuvé', 'acceptée', 'accepté', 'archivée']],
    ['jetee', 'jetée', ['jeté', 'jete', 'annulée', 'annulé', 'annule', 'abandonnée', 'abandonné', 'refusée', 'refusé', 'rejetée', 'supprimée']],
    ['fusionnee', 'fusionnée (doublon absorbé)', ['fusionné', 'fusionne', 'doublon', 'absorbée', 'absorbé']],
  ],
  ambigus: { 'fait': ['finie', 'validee'], 'faite': ['finie', 'validee'], 'fermée': ['validee', 'jetee', 'fusionnee'], 'close': ['validee', 'jetee', 'fusionnee'], 'ouverte': OUV, 'active': OUV },
  initiaux: ['envoyee'], // ajouter ; l'import (importer) et bot.js écrivent aussi d'autres états d'origine
  groupes: {
    ouverts: OUV,                                                  // ce qu'un bot a encore à faire (mes)
    vivants: OUV.concat('finie'),                                  // on peut encore fusionner dedans ou y noter (Genie)
    faits: ['finie', 'validee'],                                   // [x] dans WISHLIST.md, « déjà faite » dans la liste de tâches
    avec_fin: ['finie', 'validee', 'jetee', 'fusionnee'],          // date de fin posée
    mortes: ['jetee', 'fusionnee'],                                // fermées sans être faites : sections du bas de WISHLIST.md
    bureau: ['recue', 'en-cours', 'bloquee', 'finie'],             // tâches des bots (l'Accueil, bureau du Workshop)
    en_main: ['recue', 'en-cours'],                                // le bot la tient (prise) : liberer
  },
  // [action, de, vers, qui, opt] ; commande : action de taches.js changer (CLI recue|prendre|...)
  transitions: [
    ['recue',   ['envoyee'], 'recue', BOT_TACHE, { commande: true }],
    ['prendre', ['envoyee', 'recue', 'bloquee'], 'en-cours', BOT_TACHE, { commande: true }], // finie : seul rouvrir (Proprietaire)
    ['bloquer', ['envoyee', 'recue', 'en-cours'], 'bloquee', BOT_TACHE, { commande: true, note: true }],
    ['finir',   ['envoyee', 'recue', 'en-cours', 'bloquee'], 'finie', BOT_TACHE, { commande: true }],
    // valider, refuser : le jugement d'une tâche finie, par le propriétaire ou le chargé de son projet (plan béton P3.3) ; refusée = à refaire, la raison dans sa note
    ['valider', ['finie'], 'validee', ['proprietaire', 'charge'], { commande: true }],
    ['refuser', ['finie'], 'envoyee', ['proprietaire', 'charge'], { commande: true, note: true }],
    ['refuser', ['finie'], 'bloquee', ['proprietaire', 'charge'], { note: true }], // troisième refus : accompagnement
    ['prouver', ['finie'], 'validee', ['genie']], // la base, quand la vérification de la tâche a passé (taches.js) ; pas une commande
    ['jeter',   ['envoyee', 'recue', 'en-cours', 'bloquee', 'finie'], 'jetee', ['proprietaire'], { commande: true }],
    ['rouvrir', ['finie', 'validee', 'jetee', 'fusionnee'], 'envoyee', ['proprietaire'], { commande: true, note: true }],
    ['liberer', ['recue', 'en-cours'], 'envoyee', BOT_TACHE, { commande: true }], // le bot rend sa prise : retour à faire
    // debloquer (T-000647) : la question qui bloquait la tâche a reçu sa réponse (automatique dans repondre, ou à la main par le chargé du projet) : retour à faire pour son bot
    ['debloquer', ['bloquee'], 'envoyee', ['proprietaire', 'charge'], { commande: true }],
    ['assigner', ['recue', 'en-cours', 'bloquee'], 'envoyee', ['proprietaire', 'charge']], // un autre bot repart de « envoyee »
    ['fusionner', OUV.concat('finie'), 'fusionnee', ['proprietaire', 'charge', 'genie']],
    // annuler (tri de l'Accueil) : défait le dernier geste de Proprietaire si la tâche n'a pas bougé depuis
    ['annuler', ['validee'], 'finie', ['proprietaire']],                                    // annule valider
    ['annuler', ['jetee'], ['envoyee', 'recue', 'en-cours', 'bloquee', 'finie'], ['proprietaire']], // annule jeter
    ['annuler', ['envoyee'], ['finie', 'validee', 'jetee', 'fusionnee'], ['proprietaire']],   // annule rouvrir
  ],
});

// ---------- Question (taches.db, questions.etat) : Genie et bots -> Proprietaire ----------
const QUESTION = fabriquer('QUESTION', {
  nom: 'question', ou: 'taches.db, table questions, colonne etat', base: 'taches', table: 'questions', colonne: 'etat',
  message: 'question : transition d\'état interdite (noyau/etats.js)',
  etats: [
    ['ouverte', 'ouverte (attend Proprietaire)', ['en attente', 'à répondre', 'sans réponse', 'non répondue', 'posée', 'attend proprietaire']],
    ['repondue', 'répondue', ['répondu', 'repondu', 'fini', 'finie', 'terminée', 'fermée', 'close', 'traitée', 'réglée']],
  ],
  initiaux: ['ouverte'],
  transitions: [
    ['repondre', ['ouverte'], 'repondue', ['proprietaire', 'charge']],
    ['clore-classeur', ['ouverte'], 'repondue', ['proprietaire']], // question du Classeur sans objet, pas un des trois choix
  ],
});

// ---------- Demande de validation (taches.db, validations.etat) ----------
const VALIDATION = fabriquer('VALIDATION', {
  nom: 'demande de validation', ou: 'taches.db, table validations, colonne etat (+ geste quand fermée)', base: 'taches', table: 'validations', colonne: 'etat',
  message: 'demande de validation : transition d\'état interdite (noyau/etats.js)',
  etats: [
    ['a-valider', 'à valider par Proprietaire', ['en attente', 'ouverte', 'demandée', 'à approuver', 'à confirmer']],
    ['fermee', 'fermée (geste de Proprietaire)', ['fermé', 'close', 'traitée', 'décidée', 'fini', 'terminée', 'validée', 'annulée', 'modifiée']],
  ],
  initiaux: ['a-valider', 'fermee'], // fermee d'emblée : demande importée avec son geste (ancien registre, import du 21 nov. 2026)
  transitions: [['fermer', ['a-valider'], 'fermee', ['proprietaire', 'import']]],
});

// ---------- Feu vert (taches.db, feux_verts) : aucune colonne d'état, un feu vert accordé ne change plus ----------
const FEU_VERT = fabriquer('FEU_VERT', {
  nom: 'feu vert', ou: 'taches.db, table feux_verts (pas de colonne : présent = accordé, déclencheurs « ne change plus »)',
  etats: [['accorde', 'accordé', ['autorisé', 'autorisation', 'donné', 'feu vert', 'vert', 'permis']]],
  initiaux: ['accorde'], transitions: [],
});

// ---------- Règle du Classeur (classeur.db, regles.etat) ----------
const REGLE = fabriquer('REGLE', {
  nom: 'règle', ou: 'classeur.db, table regles, colonne etat', base: 'classeur', table: 'regles', colonne: 'etat',
  message: 'règle : transition d\'état interdite (une règle remplacée le reste ; noyau/etats.js)',
  etats: [
    ['active', 'active', ['en vigueur', 'appliquée', 'actuelle', 'valide']],
    ['en-question', 'en question (attend Proprietaire)', ['en attente', 'à trancher', 'proposée', 'contestée', 'question']],
    ['remplacee', 'remplacée', ['remplacé', 'obsolète', 'périmée', 'ancienne', 'ancienne version']],
  ],
  initiaux: ['active', 'en-question'],
  groupes: { en_place: ['active', 'en-question'] }, // la version en place (on la remplace, on la retrouve comme doublon)
  transitions: [
    ['activer', ['en-question'], 'active', ['proprietaire']],          // réponse de Proprietaire (synchroniser) ou examiner
    ['remplacer', ['active', 'en-question'], 'remplacee', ['proprietaire', 'import']], // import : manifeste relu, « remplace » prouvé par Proprietaire
    ['retirer', ['active', 'en-question'], 'remplacee', ['proprietaire']], // doublon classé, sans nouvelle règle (oui de Proprietaire)
  ],
});

// ---------- Boîte d'envoi du Classeur (classeur.db, outbox.etat) ----------
const OUTBOX = fabriquer('OUTBOX', {
  nom: 'question du Classeur (boîte d\'envoi)', ou: 'classeur.db, table outbox, colonne etat', base: 'classeur', table: 'outbox', colonne: 'etat',
  message: 'question du Classeur fermée ou figée : transition d\'état interdite (noyau/etats.js)',
  etats: [
    ['a-publier', 'à publier (boîte d\'envoi)', ['à envoyer', 'boîte d envoi', 'pas envoyée', 'en file']],
    ['publiee', 'publiée (attend Proprietaire)', ['posée', 'envoyée', 'en attente de réponse', 'attend proprietaire']],
    ['a-examiner', 'à examiner (réponse libre)', ['à trancher', 'réponse libre']],
    ['resolue', 'résolue', ['résolu', 'fini', 'finie', 'terminée', 'fermée', 'close', 'traitée', 'réglée']],
  ],
  ambigus: { 'en attente': ['a-publier', 'publiee'] },
  initiaux: ['a-publier'],
  groupes: { a_synchroniser: ['a-publier', 'publiee'] },
  transitions: [
    ['publier', ['a-publier'], 'publiee', ['classeur']],
    ['appliquer', ['publiee'], 'resolue', ['classeur']],     // un des trois choix exacts de Proprietaire, appliqué
    ['a-examiner', ['publiee'], 'a-examiner', ['classeur']], // réponse libre ou choix impossible : rien n'est deviné
    ['examiner', ['a-examiner'], 'resolue', ['proprietaire']],
    ['retirer', ['publiee', 'a-examiner'], 'resolue', ['proprietaire']], // sans objet / doublon, n'applique pas un des trois choix
  ],
});

// ---------- Fiche du Catalogue (fiche.json, statut ; noyau.js /api/noyau/statut) ----------
const FICHE_CODES = ['a-valider', 'retenu', 'a-corriger', 'elimine'];
const FICHE = fabriquer('FICHE', {
  nom: 'fiche du Catalogue', ou: 'fiche.json, champ statut (route /api/noyau/statut de noyau.js)',
  etats: [
    ['a-valider', 'à valider', ['en attente', 'nouvelle', 'à voir']],
    ['retenu', 'retenu', ['retenue', 'gardé', 'gardée', 'accepté', 'approuvé', 'validé']],
    ['a-corriger', 'à corriger', ['à refaire', 'à reprendre', 'corriger']],
    ['elimine', 'éliminé', ['éliminée', 'rejeté', 'refusé', 'jeté', 'annulé']],
  ],
  initiaux: ['a-valider'],
  transitions: FICHE_CODES.map(v => ['statut', FICHE_CODES, v, ['proprietaire'], v === 'a-corriger' ? { note: true } : {}]), // tout -> tout (Proprietaire) ; à corriger : note
});

// ---------- Tâche vue des commandes de bot.js (liste.js, bot.js) : une PROJECTION de TACHE, pas un état stocké ----------
const TACHE_COMMANDE = fabriquer('TACHE_COMMANDE', {
  nom: 'tâche vue de bot.js', ou: 'liste.js (champ taches), bot.js fini|bloque|reprend ; vue de taches.etat',
  vue: 'TACHE',
  etats: [
    ['en-cours', 'en cours', ['encours', 'reprend', 'reprendre', 'reçue', 'prise', 'au travail']],
    ['bloque', 'bloquée', ['bloquée', 'bloqué', 'bloquee', 'coincé', 'en panne']],
    ['fini', 'finie (à valider)', ['finie', 'terminé', 'terminée', 'à valider', 'livré']],
  ],
  transitions: [
    ['reprendre', ['bloque'], 'en-cours', BOT_TACHE],
    ['bloquer', ['en-cours'], 'bloque', BOT_TACHE],
    ['finir', ['en-cours', 'bloque'], 'fini', BOT_TACHE],
  ],
  extra: {
    depuisTache: gele({ recue: 'en-cours', 'en-cours': 'en-cours', bloquee: 'bloque', finie: 'fini' }), // les autres états gardent leur code
    action: gele({ 'en-cours': 'prendre', bloque: 'bloquer', fini: 'finir' }),                          // état demandé -> action de taches.js
    importAncien: gele({ fini: 'validee', 'en-cours': 'en-cours', bloque: 'bloquee' }),                  // importer-taches.js (étape 3) : l'ancien « fini » = validé
  },
});

const REMISE = fabriquer('REMISE', {
  nom:'remise pour revue', ou:'taches.db, remises_revue', base:'taches',table:'remises_revue',colonne:'etat',
  message:'remise : transition interdite',
  etats:[['envoi','envoi en cours'],['recu','webhook reçu'],['en-revue','revue commencée']],
  initiaux:['envoi'],
  transitions:[
    ['livrer',['envoi'],'recu',['genie']],
    ['examiner',['envoi','recu'],'en-revue',['charge']],
    ['relancer',['recu','en-revue'],'envoi',['genie']]
  ]
});
const ENTITES = gele({ REMISE, TACHE, QUESTION, VALIDATION, FEU_VERT, REGLE, OUTBOX, FICHE, TACHE_COMMANDE });
const NOMS_ENTITE = new Map(Object.entries({
  TACHE: ['tache', 'taches', 'tâche', 'tâches', 'wishlist', 'souhait', 'souhaits'], QUESTION: ['question', 'questions', 'question genie', 'question de bot'],
  VALIDATION: ['validation', 'validations', 'demande', 'demandes', 'demande de validation', 'a valider par proprietaire'], FEU_VERT: ['feu vert', 'feux verts', 'feu-vert', 'feux-verts', 'autorisation', 'autorisations'],
  REGLE: ['regle', 'regles', 'règle', 'règles', 'classeur'], OUTBOX: ['outbox', 'boite d envoi', 'boîte d\'envoi', 'question du classeur', 'questions du classeur'],
  FICHE: ['fiche', 'fiches', 'catalogue', 'statut de fiche'], TACHE_COMMANDE: ['commande', 'tache commande', 'tache-commande', 'taches json', 'babillard', 'tache babillard', 'tache-babillard'], // les trois derniers : anciens noms, encore compris
}).flatMap(([k, l]) => l.concat(k).map(m => [normaliser(m), k])));
function entite(e) {
  if (e && typeof e === 'object' && e.codes) return e;
  const k = NOMS_ENTITE.get(normaliser(e));
  if (!k) throw usage('entité inconnue : « ' + (e === undefined ? '' : e) + ' » (' + Object.keys(ENTITES).map(x => x.toLowerCase()).join(', ') + ')');
  return ENTITES[k];
}

// ---------- Dimensions fermées (champs qui ne sont PAS des états) ----------
// valeurs : [[code, nom, [alias], cle?]] ; cle : nom court quand le code est un nombre (priorité).
function dimension(cle, d) {
  const valeurs = gele(d.valeurs.map(([code, nom, alias, c]) => gele({ code, nom, alias: gele(alias || []), cle: c === undefined ? String(code) : c })));
  const index = new Map();
  for (const v of valeurs) for (const m of [String(v.code), v.cle, v.nom].concat(v.alias)) { const k = normaliser(m); if (!k) continue; const x = index.get(k); if (x && x !== v.code) throw new Error('etats.js : ' + cle + ' : « ' + m + ' » ambigu'); index.set(k, v.code); }
  const codes = gele(valeurs.map(v => v.code));
  const o = { cle, nom: d.nom, ou: d.ou, base: d.base || null, table: d.table || null, colonne: d.colonne || null, entre: !!d.entre, declencheur: d.declencheur || null, valeurs, codes, _index: index,
    connu: c => codes.includes(c), nomDe: c => (valeurs.find(v => v.code === c) || {}).nom || String(c),
    resoudre: t => { const k = normaliser(t); if (index.has(k)) return index.get(k); throw usage(d.nom + ' inconnue : « ' + t + ' » (' + valeurs.map(v => v.cle + (v.cle !== String(v.code) ? ' = ' + v.code : '') + (v.alias.length ? ' [' + v.alias.join(', ') + ']' : '')).join(' ; ') + ')'); } };
  for (const v of valeurs) o[constante(v.cle)] = v.code;
  Object.assign(o, d.extra || {});
  return gele(o);
}
const PRIORITE = dimension('PRIORITE', {
  nom: 'priorité', ou: 'taches.db, taches.priorite (1 haute, 2 normale, 3 basse) ; « ⚡ Wish urgent » = haute', base: 'taches', table: 'taches', colonne: 'priorite', entre: true,
  valeurs: [[1, 'haute (urgent)', ['urgent', 'urgente', 'prioritaire', 'élevée', 'important', 'importante', '⚡'], 'haute'], [2, 'normale', ['normal', 'moyenne', 'par défaut', 'defaut'], 'normale'], [3, 'basse', ['bas', 'faible', 'plus tard', 'pas pressé'], 'basse']],
  extra: { urgente: p => Number(p) === 1 },
});
const SOURCE_COMMANDE = 'babillard'; // valeur STOCKÉE dans taches.db (contrainte de la base, 39 tâches) : gardée telle quelle ; le code passe par cette constante
const SOURCE_TACHE = dimension('SOURCE_TACHE', { nom: 'source de tâche', ou: 'taches.db, taches.source', base: 'taches', table: 'taches', colonne: 'source',
  valeurs: [['atelier', 'geste du propriétaire dans un outil du Workshop (ancien code gardé : la base le fige)'], ['chat', 'chat d\'un bot'], [SOURCE_COMMANDE, 'commande d\'un bot (bot.js) ; ancien nom gardé : la base le fige'], ['observateur', 'observateur de l\'Accueil'], ['import', 'import (WISHLIST.md, anciens registres)']] });
const TYPE_QUESTION = dimension('TYPE_QUESTION', { nom: 'type de question', ou: 'taches.db, questions.type (déclencheur questions_type_connu)', base: 'taches', table: 'questions', colonne: 'type', declencheur: 'questions_type_connu',
  valeurs: [['contradiction', 'contradiction (Genie)'], ['doublon', 'doublon possible (Genie)'], ['projet', 'projet manquant (Genie)'], ['destinataire', 'bot manquant (Genie ; plus posée depuis T-000760 : palier ouvrier par défaut, code gardé pour les anciennes questions)'], ['bot', 'question d\'un bot à Proprietaire']] });
const LECTURE_REPONSE = dimension('LECTURE_REPONSE', { nom: 'lecture d\'une réponse', ou: 'taches.db, historique_questions : ligne action « lire » du bot = lue (reponses --qui)',
  valeurs: [['non-lue', 'pas encore lue', ['nouvelle', 'à lire']], ['lue', 'lue par le bot', ['vue']]], extra: { ACTION: 'lire' } });
const GESTE_VALIDATION = dimension('GESTE_VALIDATION', { nom: 'geste de Proprietaire sur une demande', ou: 'taches.db, validations.geste (non nul ⇔ fermee ; déclencheurs validations_geste_*)', base: 'taches', table: 'validations', colonne: 'geste',
  valeurs: [['valider', 'validé', ['ok', 'accepter', 'approuver']], ['annuler', 'annulé', ['jeter', 'refuser']], ['modifier', 'à modifier', ['corriger', 'changer']]],
  extra: { action: gele({ valider: 'valider', annuler: 'jeter', modifier: 'modifier' }) } }); // geste -> action dans la base (valider, jeter : tri)
const GESTE_TRI = dimension('GESTE_TRI', { nom: 'geste de tri de Proprietaire', ou: 'taches.db, historique.action (Accueil : ✓, glisser) ; annuler défait le dernier',
  valeurs: [['valider', 'validé', ['ok', 'vu et validé']], ['garder', 'gardé', ['garde', 'oui']], ['plus-tard', 'plus tard (priorité basse)', ['plus tard', 'reporter']], ['jeter', 'jeté', ['jete', 'non', 'poubelle']]],
  extra: { HISTORIQUE: gele(['valider', 'garder', 'plus-tard', 'jeter', 'rouvrir', 'annuler']), NOM_ROUVRIR: 'a-refaire' } }); // actions lues dans l'historique (rouvrir = à refaire)
const RESULTAT_SOUHAIT = dimension('RESULTAT_SOUHAIT', { nom: 'résultat d\'un souhait', ou: 'souhait() / repondre (Genie), questions.resultat (JSON)',
  valeurs: [['nouvelle', 'nouvelle tâche'], ['fusionnee', 'fusionné dans une tâche'], ['ajoutee', 'ajouté en note'], ['question', 'question à Proprietaire'], ['abandonne', 'abandonné'], ['repondue', 'réponse notée']] });
const PORTEE = dimension('PORTEE', { nom: 'portée de règle', ou: 'classeur.db, regles.portee', base: 'classeur', table: 'regles', colonne: 'portee',
  valeurs: [['tous', 'tous les bots', ['toute l equipe', 'generale', 'générale']], ['bot', 'un bot', ['un bot']], ['projet', 'un projet', ['un projet', 'jeu']]] });
const TYPE_OUTBOX = dimension('TYPE_OUTBOX', { nom: 'type de question du Classeur', ou: 'classeur.db, outbox.type', base: 'classeur', table: 'outbox', colonne: 'type',
  valeurs: [['contradiction', 'contradiction'], ['ressemblance', 'ressemblance forte'], ['manifeste', 'question du manifeste d\'import']] });
const ROLE_ALIAS = dimension('ROLE_ALIAS', { nom: 'rôle d\'une clé d\'import', ou: 'classeur.db, alias.role', base: 'classeur', table: 'alias', colonne: 'role',
  valeurs: [['regle', 'règle'], ['fusion', 'fusion'], ['doublon', 'doublon'], ['remplace', 'remplace'], ['question', 'question']] });
const DECISION_EXAMEN = dimension('DECISION_EXAMEN', { nom: 'décision d\'examen', ou: 'classeur.js examiner (réponse libre de Proprietaire)',
  valeurs: [['garder-les-deux', 'garder les deux', ['les deux']], ['garder', 'garder l\'ancienne'], ['remplacer', 'remplacer par la nouvelle']] });
const COLONNE_ACCUEIL = dimension('COLONNE_ACCUEIL', { nom: 'colonne de l\'Accueil', ou: 'accueil/serveur.js wishlist() (projection de taches.etat)',
  valeurs: [['afaire', 'À faire'], ['encours', 'En cours'], ['bloquees', 'Bloquées'], ['avalider', 'À valider']],
  extra: { depuisTache: gele({ envoyee: 'afaire', recue: 'encours', 'en-cours': 'encours', bloquee: 'bloquees', finie: 'avalider', validee: 'avalider' }) } }); // jetee, fusionnee : hors tableau
const STATUT_TRI = dimension('STATUT_TRI', { nom: 'statut de tri', ou: 'taches.js trier (projection de taches.etat)',
  valeurs: [['afaire', 'à faire'], ['encours', 'en cours'], ['fait', 'fait']],
  extra: { depuis: e => TACHE.FAITS.includes(e) ? 'fait' : e === TACHE.ENVOYEE ? 'afaire' : 'encours' } });
const MARQUE_WISHLIST = dimension('MARQUE_WISHLIST', { nom: 'case de WISHLIST.md', ou: 'wishlist-md.js (rendu), importer-taches.js (import)',
  valeurs: [[' ', 'à faire', [], 'vide'], ['~', 'en cours', [], 'tilde'], ['x', 'fait', ['cochée'], 'coche']],
  extra: { depuis: e => e === TACHE.EN_COURS || e === TACHE.BLOQUEE ? '~' : TACHE.FAITS.includes(e) ? 'x' : ' ',
    importAncien: gele({ x: 'validee', X: 'validee', '~': 'en-cours', ' ': 'envoyee' }) } }); // import de l'étape 3 : [x] = validé
// Statut d'un bot = sa face (Accueil : éveillé / endormi ; post-it de la liste de tâches). Dérivé de taches.db SEULEMENT (22 nov. 2026) :
// une tâche en cours -> travaille ; sinon une tâche bloquée ou une question ouverte du bot -> attente ; sinon repos
// (envoyée, reçue, finie : le bot ne travaille pas dessus). Calcul unique : noyau/statut-bots.js (GET /api/statuts-bots, /api/bureau).
// Présence (T-000645, Proprietaire 28 nov. 2026) : SEULE une passe ouverte dans taches.db (table passes) = au travail.
// nPasses = nombre de passes vivantes du bot. Règle unique (étape 3, 28 nov. 2026) : passe ouverte = au travail ; sinon question
// ouverte ou tâche bloquée = en attente ; sinon au repos. Une passe sans nouvelles 60 min rend sa tâche (taches.js) : plus de « pris ? ».
const STATUT_BOT = dimension('STATUT_BOT', { nom: 'statut d\'un bot (sa face)', ou: 'noyau/statut-bots.js (taches.db : passes vivantes, tâches que le bot tient ou de son rôle, questions ouvertes du bot)',
  valeurs: [['travaille', 'au travail', ['travail']], ['attente', 'en attente', ['attend']], ['repos', 'au repos', ['sommeil', 'dort']]],
  extra: { depuis: (etatsTaches, nQuestions, nPasses) => {
    if (Number(nPasses) > 0) return 'travaille';
    return [].concat(etatsTaches || []).includes(TACHE.BLOQUEE) || Number(nQuestions) > 0 ? 'attente' : 'repos'; } } });
// Niveau d'un personnage (Proprietaire, 25 nov. 2026) : esquisse tant qu'un critère de composition n'est pas décidé (noyau/composition.js,
// CRITERES) ; « niveau Unreal » (✔ bleu) quand tous le sont ; « niveau MetaHuman » viendra avec son module (Unreal derrière).
const NIVEAU_PERSONNAGE = dimension('NIVEAU_PERSONNAGE', { nom: "niveau d’un personnage", ou: 'noyau/composition.js (dérivé de classeur.db, table composition)',
  valeurs: [['esquisse', 'esquisse', ['brouillon']], ['unreal', 'niveau Unreal', ['bleu', 'pret']], ['metahuman', 'niveau MetaHuman', ['meta']]],
  extra: { depuis: (criteres, metahuman) => (criteres || []).every(c => c.fait) ? (metahuman ? 'metahuman' : 'unreal') : 'esquisse' } });
const ETAT_FINITION = dimension('ETAT_FINITION', { nom: 'état d\'une finition du Catalogue', ou: 'fiche.json de l\'article, finitions[].etat (noyau/finitions.js ; la raison d\'une erreur est dans finitions[].raison)',
  valeurs: [['demandee', 'demandée (clic de Proprietaire, pas encore traitée)', ['demandée']], ['en-cours', 'en cours de traitement', ['en cours']], ['faite', 'faite (modèle modifié, original copié)'], ['erreur', 'erreur ou non disponible (voir la raison)']] });
// Palier d'un bot et d'une tâche (T-000760, plan béton U3) : le SEUL mécanisme de destinataire. Une tâche porte un palier (ouvrier par
// défaut) ou un rôle unique ; jamais un nom de bot. bots.role est UNIQUE : charge:<projet> | specialiste:<specialite> | developpeur:<profil>. Une tâche de palier P sans rôle va à n'importe quel bot libre de ce palier ; une tâche de rôle R, au seul bot
// qui tient R. L'horloge ne sert jamais un chargé comme un ouvrier.
const ETIQUETTE_ROLE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const PALIER = dimension('PALIER', { nom: 'palier', ou: 'taches.db, bots.palier et taches.palier (rôle unique : bots.role, taches.role)', base: 'taches',
  valeurs: [['charge', 'chargé de projet', ['chargé', 'charge de projet']],
    ['specialiste', 'spécialiste', ['spécialiste']], ['ouvrier', 'ouvrier', ['ouvriers']]],
  extra: {
    DEFAUT: 'ouvrier',
    // Rôle -> son palier ; rôle mal formé : null (refusé par roleValide).
    ASSISTANT: 'assistant:personnel',
    duRole: r => {
      if (r === PALIER.ASSISTANT) return 'charge';
      const m = /^(charge|specialiste|developpeur|releve):(.+)$/.exec(String(r || ''));
      return m && ETIQUETTE_ROLE.test(m[2]) ? (['developpeur','releve'].includes(m[1]) ? 'ouvrier' : m[1]) : null;
    },
  } });
// Un rôle normalisé (minuscules, sans espaces) ou une erreur claire (code 2). Vide -> null (aucun rôle : ouvrier).
function roleValide(r) {
  const s = String(r === undefined || r === null ? '' : r).trim().toLowerCase();
  if (!s) return null;
  if (!PALIER.duRole(s)) throw usage('rôle invalide : « ' + s + ' » (charge:<projet> | specialiste:<specialite> | developpeur:<profil> | assistant:personnel | releve:<projet>)');
  return s;
}
// Palier d'une adresse de tâche { role?, palier? } : le rôle impose son palier ; sinon le palier donné, sinon ouvrier.
function adresse(o) {
  o = o || {};
  const role = roleValide(o.role);
  if (role?.startsWith('releve:')) throw usage('La réserve de relève ne reçoit pas de tâches.');
  if (role) {
    const p = PALIER.duRole(role);
    if (o.palier && String(o.palier).trim() && PALIER.resoudre(o.palier) !== p) throw usage('rôle ' + role + ' et palier ' + o.palier + ' : le rôle impose le palier ' + p);
    return { role, palier: p };
  }
  return { role: null, palier: o.palier && String(o.palier).trim() ? PALIER.resoudre(o.palier) : PALIER.DEFAUT };
}
const EXECUTION_BOT = dimension('EXECUTION_BOT', { nom: 'exécution du bot', ou: 'taches.db, bots.execution', base: 'taches', table: 'bots', colonne: 'execution',
  valeurs: [['webhook', 'Webhook'], ['codex', 'Codex CLI']] });
const DIMENSIONS = gele({ EXECUTION_BOT, PALIER, ETAT_FINITION, NIVEAU_PERSONNAGE, PRIORITE, SOURCE_TACHE, TYPE_QUESTION, LECTURE_REPONSE, GESTE_VALIDATION, GESTE_TRI, RESULTAT_SOUHAIT, PORTEE, TYPE_OUTBOX, ROLE_ALIAS, DECISION_EXAMEN, COLONNE_ACCUEIL, STATUT_TRI, MARQUE_WISHLIST, STATUT_BOT });

// ---------- Résoudre un état (langage naturel) ----------
function listeEtats(X) {
  return X.etats.map(e => e.code + ' = ' + e.nom + (e.alias.length ? ' [' + e.alias.join(', ') + ']' : '')).join(' ; ');
}
// -> { entite, etat, nom, via } ; via : code | nom | alias. Inconnu ou ambigu : erreur (code 2) qui liste les états.
function resoudre(ent, texte) {
  const X = entite(ent), k = normaliser(texte);
  const x = X._index.get(k);
  if (x) return { entite: X.cle, etat: x.etat, nom: X.nomDe(x.etat), via: x.via };
  if (X.ambigus[k]) throw usage(X.nom + ' : « ' + texte + ' » est ambigu (' + X.ambigus[k].map(c => c + ' = ' + X.nomDe(c)).join(' ou ') + ') : dis lequel. États : ' + listeEtats(X));
  throw usage(X.nom + ' : état inconnu « ' + texte + ' ». États : ' + listeEtats(X));
}
// Toutes les entités et dimensions : [{ entite|dimension, etat|valeur, nom, via, ambigu? }] ; rien trouvé = erreur avec la liste complète.
function resoudreTout(texte) {
  const k = normaliser(texte), R = [];
  for (const X of Object.values(ENTITES)) {
    const x = X._index.get(k);
    if (x) R.push({ entite: X.cle, etat: x.etat, nom: X.nomDe(x.etat), via: x.via });
    else if (X.ambigus[k]) R.push({ entite: X.cle, ambigu: X.ambigus[k].slice() });
  }
  for (const D of Object.values(DIMENSIONS)) if (D._index.has(k)) { const c = D._index.get(k); R.push({ dimension: D.cle, valeur: c, nom: D.nomDe(c) }); }
  if (!R.length) throw usage('« ' + texte + ' » ne correspond à aucun état.\n' + Object.values(ENTITES).map(X => '  ' + X.cle.toLowerCase() + ' : ' + listeEtats(X)).join('\n'));
  return R;
}
function verifierCode(ent, code, quoi) {
  const X = entite(ent);
  if (!X.connu(code)) throw usage(X.nom + ' : état inconnu « ' + code + ' »' + (quoi ? ' (' + quoi + ')' : '') + '. États : ' + X.codes.join(', '));
  return code;
}

// ---------- Transitions ----------
// Renvoie la règle appliquée ; refuse (code 4, 409) une transition hors table ou un acteur non permis. ctx : { action, responsable }.
function regle(ent, de, vers, ctx) {
  const X = entite(ent); ctx = ctx || {};
  return X.transitions.filter(r => r.de.includes(de) && r.vers === vers && (!ctx.action || r.action === ctx.action));
}
function transition(ent, de, vers, qui, ctx) {
  const X = entite(ent); ctx = ctx || {};
  verifierCode(X, de, 'départ'); verifierCode(X, vers, 'arrivée');
  const R = regle(X, de, vers, ctx);
  if (!R.length) {
    const v = X.vers(de);
    throw refus(X.nom + ' : transition interdite « ' + de + ' » -> « ' + vers + ' »' + (ctx.action ? ' par « ' + ctx.action + ' »' : '') + ' (depuis « ' + de + ' » : ' + (v.length ? v.join(', ') : 'aucune, état final') + ')');
  }
  const ok = R.find(r => peut(r.qui, qui, ctx));
  if (!ok) throw refus(X.nom + ' : « ' + (qui || '(personne)') + ' » ne peut pas faire « ' + de + ' » -> « ' + vers + ' » (permis : ' + [...new Set(R.flatMap(r => r.qui))].map(r => ROLES[r].nom).join(', ') + ')');
  return ok;
}
const permis = (ent, de, vers, qui, ctx) => { try { transition(ent, de, vers, qui, ctx); return true; } catch (e) { if (e.code_sortie === 4 || e.code_sortie === 2) return false; throw e; } };

// ---------- SQL : CHECK et déclencheurs générés ----------
const q = v => typeof v === 'number' ? String(v) : "'" + String(v).replace(/'/g, "''") + "'";
const checkIn = (colonne, valeurs) => 'CHECK (' + colonne + ' IN (' + valeurs.map(q).join(',') + '))';
const sqlIn = valeurs => '(' + valeurs.map(q).join(',') + ')'; // pour les WHERE : etat IN ('a','b')
function check(nom, colonne) { // CHECK d'une entité (colonne d'état) ou d'une dimension
  const X = ENTITES[nom] || DIMENSIONS[nom] || entite(nom), col = colonne || X.colonne;
  if (X.entre) return 'CHECK (' + col + ' BETWEEN ' + Math.min(...X.codes) + ' AND ' + Math.max(...X.codes) + ')';
  return checkIn(col, X.codes);
}
const echapper = s => String(s).replace(/'/g, "''");
// Déclencheurs d'une base : { nom: sql } (sql exactement comme rangé dans sqlite_master : comparé tel quel).
function declencheurs(base) {
  const D = {};
  for (const X of Object.values(ENTITES)) {
    if (X.base !== base || !X.table) continue;
    const paires = [...new Set(X.transitions.flatMap(r => r.de.map(d => d + '>' + r.vers)))].sort();
    D[X.table + '_transition'] = 'CREATE TRIGGER ' + X.table + '_transition BEFORE UPDATE OF ' + X.colonne + ' ON ' + X.table +
      ' WHEN NEW.' + X.colonne + ' IS NOT OLD.' + X.colonne + ' AND OLD.' + X.colonne + ' IN ' + sqlIn(X.codes) + ' AND NEW.' + X.colonne + ' IN ' + sqlIn(X.codes) +
      ' AND OLD.' + X.colonne + " || '>' || NEW." + X.colonne + ' NOT IN ' + sqlIn(paires) + " BEGIN SELECT RAISE(ABORT, '" + echapper(X.message) + "'); END";
  }
  if (base === 'taches') {
    D.questions_type_connu = 'CREATE TRIGGER questions_type_connu BEFORE INSERT ON questions WHEN NEW.type IS NULL OR NEW.type NOT IN ' + sqlIn(TYPE_QUESTION.codes) +
      " BEGIN SELECT RAISE(ABORT, 'type de question inconnu (noyau/etats.js : " + echapper(TYPE_QUESTION.codes.join(', ')) + ")'); END";
    // fermee <=> geste non nul, geste dans la liste fermée (avant : un état caché dans une colonne libre)
    const incoherent = '(NEW.etat = ' + q(VALIDATION.FERMEE) + ") <> (NEW.geste IS NOT NULL) OR (NEW.geste IS NOT NULL AND NEW.geste NOT IN " + sqlIn(GESTE_VALIDATION.codes) + ')';
    const msg = "'demande de validation : fermée ⇔ geste (" + echapper(GESTE_VALIDATION.codes.join(', ')) + ") (noyau/etats.js)'";
    D.validations_geste_ajout = 'CREATE TRIGGER validations_geste_ajout BEFORE INSERT ON validations WHEN ' + incoherent + ' BEGIN SELECT RAISE(ABORT, ' + msg + '); END';
    D.validations_geste_maj = 'CREATE TRIGGER validations_geste_maj BEFORE UPDATE OF etat, geste ON validations WHEN ' + incoherent + ' BEGIN SELECT RAISE(ABORT, ' + msg + '); END';
  }
  return D;
}
// Pose (ou remet) les déclencheurs générés : idempotent, DROP + CREATE dans UNE transaction, aucune donnée touchée. -> true si changé.
function ajusterDeclencheurs(db, base, enTransaction) {
  const D = declencheurs(base), lu = n => (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(n) || {}).sql;
  if (Object.keys(D).every(n => lu(n) === D[n])) return false;
  enTransaction(db, () => { for (const n of Object.keys(D)) if (lu(n) !== D[n]) { db.exec('DROP TRIGGER IF EXISTS ' + n); db.exec(D[n]); } });
  return true;
}
// Colonnes à CHECK fermé de chaque base -> entité ou dimension du module.
const SCHEMA = gele([
  ['taches','bots','execution','EXECUTION_BOT'],
  ['taches','remises_revue','etat','REMISE'],
  ['taches', 'taches', 'etat', 'TACHE'], ['taches', 'taches', 'priorite', 'PRIORITE'], ['taches', 'taches', 'source', 'SOURCE_TACHE'],
  ['taches', 'questions', 'etat', 'QUESTION'], ['taches', 'validations', 'etat', 'VALIDATION'],
  ['classeur', 'regles', 'etat', 'REGLE'], ['classeur', 'regles', 'portee', 'PORTEE'], ['classeur', 'outbox', 'etat', 'OUTBOX'], ['classeur', 'outbox', 'type', 'TYPE_OUTBOX'], ['classeur', 'alias', 'role', 'ROLE_ALIAS'],
].map(([base, table, colonne, nom]) => gele({ base, table, colonne, nom })));
const memes = (a, b) => { const A = a.map(String).sort(), B = b.map(String).sort(); return A.length === B.length && A.every((x, i) => x === B[i]); }; // l'ordre du CHECK ne compte pas
// Compare le CHECK réel (sqlite_master) d'une colonne au module. -> { ok, table, colonne, attendu, reel, message }
function verifierSchema(db, table, colonne) {
  const s = SCHEMA.find(x => x.table === table && x.colonne === colonne);
  if (!s) throw usage('verifierSchema : ' + table + '.' + colonne + ' n\'est pas une colonne d\'état connue (' + SCHEMA.map(x => x.table + '.' + x.colonne).join(', ') + ')');
  const X = ENTITES[s.nom] || DIMENSIONS[s.nom], attendu = X.codes.slice();
  const sql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) || {}).sql || '';
  let reel = null, m;
  if ((m = new RegExp('CHECK\\s*\\(\\s*' + colonne + '\\s+IN\\s*\\(([^)]*)\\)\\s*\\)', 'i').exec(sql))) reel = m[1].split(',').map(v => v.trim()).map(v => /^'.*'$/.test(v) ? v.slice(1, -1).replace(/''/g, "'") : Number(v));
  else if ((m = new RegExp('CHECK\\s*\\(\\s*' + colonne + '\\s+BETWEEN\\s+(-?\\d+)\\s+AND\\s+(-?\\d+)\\s*\\)', 'i').exec(sql))) { reel = []; for (let i = +m[1]; i <= +m[2]; i++) reel.push(i); }
  const ok = !!reel && memes(reel, attendu);
  return { ok, table, colonne, attendu, reel, message: ok ? table + '.' + colonne + ' : CHECK conforme' : table + '.' + colonne + ' : ' + (sql ? reel ? 'CHECK différent du module (base : ' + reel.join(', ') + ' ; module : ' + attendu.join(', ') + ')' : 'aucun CHECK fermé' : 'table absente') };
}
// Toutes les colonnes d'une base + les déclencheurs générés. -> { ok, colonnes: [...], declencheurs: [{ nom, ok }] }
function verifierBase(db, base) {
  const colonnes = SCHEMA.filter(s => s.base === base).map(s => verifierSchema(db, s.table, s.colonne));
  const lu = n => (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").get(n) || {}).sql;
  const D = declencheurs(base), decl = Object.keys(D).map(n => ({ nom: n, ok: lu(n) === D[n] }));
  return { ok: colonnes.every(c => c.ok) && decl.every(d => d.ok), colonnes, declencheurs: decl };
}

// ---------- Vue publique (GET /api/etats de l'Accueil) ----------
function publique() {
  const E = {}, Dm = {};
  for (const X of Object.values(ENTITES)) E[X.cle] = { nom: X.nom, ou: X.ou, vue: X.vue, etats: X.etats.map(e => ({ code: e.code, nom: e.nom, alias: e.alias.slice() })), groupes: X.groupes,
    transitions: X.transitions.map(r => ({ action: r.action, de: r.de.slice(), vers: r.vers, qui: r.qui.slice() })), ambigus: X.ambigus };
  for (const D of Object.values(DIMENSIONS)) Dm[D.cle] = { nom: D.nom, ou: D.ou, valeurs: D.valeurs.map(v => ({ code: v.code, cle: v.cle, nom: v.nom, alias: v.alias.slice() })) };
  return { format: 1, roles: Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, { nom: r.nom, qui: r.qui }])), entites: E, dimensions: Dm };
}

// ---------- CLI (etats.js, taches.js etats|etat, classeur.js etats|etat) ----------
const AIDE = `États officiels (noyau/etats.js) :
  etats [entité] [--json]                 entités, états (code = nom), alias, transitions (qui) ; dimensions fermées
  etat "texte" [--entite e] [--json]      l'état officiel d'un mot (« en attente », « fini », « annulé », « urgent »…) ;
                                          sans --entite : toutes les entités ; inconnu ou ambigu : refus avec la liste
  Entités : ${Object.keys(ENTITES).map(x => x.toLowerCase()).join(', ')}. Codes : 0 ok, 2 inconnu ou ambigu.`;
function decrireEntite(X) {
  const L = [X.cle.toLowerCase() + ' — ' + X.nom + ' (' + X.ou + ')' + (X.vue ? ' : vue de ' + X.vue.toLowerCase() : '')];
  for (const e of X.etats) L.push('  ' + e.code.padEnd(12) + ' ' + e.nom + (e.alias.length ? '   alias : ' + e.alias.join(', ') : ''));
  for (const [m, l] of Object.entries(X.ambigus)) L.push('  « ' + m + ' » est ambigu : ' + l.join(' ou '));
  if (X.transitions.length) { L.push('  transitions :'); for (const r of X.transitions) L.push('    ' + r.action.padEnd(10) + ' ' + r.de.join('|') + ' -> ' + r.vers + '   (' + nomsRoles(r.qui) + (r.note ? ' ; note obligatoire' : '') + ')'); }
  else L.push('  aucune transition (état figé)');
  return L.join('\n');
}
function cli(argv, opt) {
  argv = argv.slice(); opt = opt || {};
  const o = {}, pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--aide' || a === '-h' || a === '--help') { o[a.replace(/^-+/, '')] = true; continue; }
    if (a.startsWith('--')) { const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) throw usage(a + ' attend une valeur'); o[a.slice(2)] = v; i++; continue; }
    pos.push(a);
  }
  const cmd = pos.shift(), out = x => console.log(x);
  for (const k of Object.keys(o)) if (!['json', 'aide', 'h', 'help', 'entite'].includes(k)) throw usage('option inconnue : --' + k + ' (etats [entité] | etat "texte" [--entite e] [--json])');
  if (!cmd || o.aide || o.h || o.help) { out(AIDE); return cmd || o.aide ? 0 : 2; }
  if (cmd === 'etats') {
    const L = pos.length ? [entite(pos.join(' '))] : Object.values(ENTITES);
    if (o.json) { const P = publique(); out(JSON.stringify(pos.length ? P.entites[L[0].cle] : P, null, 1)); return 0; }
    out(L.map(decrireEntite).join('\n\n'));
    if (!pos.length) { out('\nDimensions fermées (pas des états) :'); for (const D of Object.values(DIMENSIONS)) out('  ' + D.cle.toLowerCase().padEnd(18) + ' ' + D.valeurs.map(v => (v.cle !== String(v.code) ? v.cle + '=' + v.code : JSON.stringify(v.code).replace(/"/g, '')) + (v.alias.length ? ' [' + v.alias.join(', ') + ']' : '')).join(' ; ') + '   (' + D.ou + ')'); }
    return 0;
  }
  if (cmd === 'etat') {
    const t = pos.join(' ');
    if (!normaliser(t)) throw usage('etat "texte" [--entite e] : le texte est requis');
    const ent = o.entite || opt.entite;
    if (ent) { const r = resoudre(ent, t); out(o.json ? JSON.stringify(r) : '« ' + t + ' » -> ' + r.entite.toLowerCase() + ' : ' + r.etat + ' (' + r.nom + ', par ' + r.via + ')'); return 0; }
    const R = resoudreTout(t);
    if (o.json) { out(JSON.stringify(R)); return 0; }
    for (const r of R) out('« ' + t + ' » -> ' + (r.dimension ? r.dimension.toLowerCase() + ' : ' + r.valeur + ' (' + r.nom + ')' : r.ambigu ? r.entite.toLowerCase() + ' : AMBIGU (' + r.ambigu.join(' ou ') + ') — précise avec --entite et un autre mot' : r.entite.toLowerCase() + ' : ' + r.etat + ' (' + r.nom + ', par ' + r.via + ')'));
    return 0;
  }
  throw usage('commande inconnue : ' + cmd + ' (etats | etat)');
}

module.exports = { EXECUTION_BOT, REMISE, PALIER, roleValide, adresse, ETAT_FINITION, ENTITES, DIMENSIONS, ROLES, TACHE, QUESTION, VALIDATION, FEU_VERT, REGLE, OUTBOX, FICHE, TACHE_COMMANDE, SOURCE_COMMANDE,
  NIVEAU_PERSONNAGE, PRIORITE, SOURCE_TACHE, TYPE_QUESTION, LECTURE_REPONSE, GESTE_VALIDATION, GESTE_TRI, RESULTAT_SOUHAIT, PORTEE, TYPE_OUTBOX, ROLE_ALIAS, DECISION_EXAMEN, COLONNE_ACCUEIL, STATUT_TRI, MARQUE_WISHLIST, STATUT_BOT,
  SCHEMA, normaliser, entite, resoudre, resoudreTout, verifierCode, regle, transition, permis, peut, checkIn, sqlIn, check, declencheurs, ajusterDeclencheurs, verifierSchema, verifierBase, publique, cli, AIDE };

if (require.main === module) {
  let code = 0;
  try { code = cli(process.argv.slice(2)); }
  catch (e) { console.error('etats : ' + e.message); code = e.code_sortie || 1; }
  process.exitCode = code;
}
