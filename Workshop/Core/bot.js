#!/usr/bin/env node
// Petit outil en ligne de commande pour les bots : écrit directement dans la liste de tâches (taches.db), sans serveur.
//   node bot.js debut  <bot> "<titre>" [--projet p] -> imprime l'identifiant de la tâche (projet par défaut : grok-engine)
//   node bot.js fini   <id> ["note"]               (aucun réveil : la commande de fin des bots est genie.js finir)
//   node bot.js bloque <id> "<raison>"             (aucun réveil)
//   node bot.js reprend <id> ["note"]             (remet en cours)
//   (états : fini, bloque, en-cours = vue TACHE_COMMANDE de noyau/etats.js ; `node etats.js etats <vue>` les liste)
//   node bot.js dit    <bot> "<message>" [alerte]
//   node bot.js prendre <bot> <id-wishlist>       (ex. P1.4d ; refusé si faite ou prise par un autre bot)
//   node bot.js liberer <bot> <id-wishlist>       (retire sa prise)
//   node bot.js question <bot> "<question>" ["<contexte>"] ["option 1"] ["option 2"] ... [--tache T-…]  -> imprime l'id Q-…
//                                                 (question dans taches.db, attachée à la tâche ; sans --tache : ta seule tâche en cours ;
//                                                  la réponse de Steve : taches.js reponses --qui <bot>, rappelée dans taches.js mes)
// Variable GROK_DONNEES : autre dossier de travail (par défaut Databases/Taches ; l'ancien nom BABILLARD marche encore).
// Fondation BD, étape 4 (21 nov. 2026) : debut, fini, bloque, reprend, prendre, liberer écrivent D'ABORD dans la base unique
// (noyau/taches.js, GROK_TACHES_DB), seule source (copies JSON retirées le 22 nov. 2026). Base en panne ou transition refusée
// (ex. reprendre une tâche finie : seul Steve la rouvre) : message « Erreur : taches.db ... », code 1, rien écrit nulle part.
'use strict';
const D = require('./liste.js');
const args = process.argv.slice(2);
let projet = 'grok-engine';
const ip = args.indexOf('--projet'); if (ip >= 0) projet = args.splice(ip, 2)[1];
{ const i = args.indexOf('--sans-reveil'); if (i >= 0) args.splice(i, 1); } // vieil appel : accepté, sans effet
let tache; const it = args.indexOf('--tache'); if (it >= 0) tache = args.splice(it, 2)[1];
const [cmd, a, b, c, ...reste] = args;
try {
  if (cmd === 'debut') console.log(D.nouvelleTache(a, b, undefined, projet).id);
  else if (cmd === 'fini') D.majTache(a, 'fini', b);
  else if (cmd === 'bloque') D.majTache(a, 'bloque', b);
  else if (cmd === 'reprend') D.majTache(a, 'en-cours', b);
  else if (cmd === 'dit') D.message(a, b, c);
  else if (cmd === 'prendre') { D.prendre(b, a); console.log('prise : ' + b); }
  else if (cmd === 'liberer') { D.liberer(b, a); console.log('libérée : ' + b); }
  else if (cmd === 'question') { const q = D.nouvelleQuestion({ de: a, question: b, contexte: c, options: reste, tache }); console.log(q.id + (q.tache ? ' (tâche ' + q.tache + ')' : '')); }
  else { console.log('Usage : voir l\'en-tête de bot.js'); process.exit(2); }
} catch (e) { console.error('Erreur : ' + e.message); process.exit(1); }
