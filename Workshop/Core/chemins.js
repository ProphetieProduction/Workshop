'use strict';
// Chemins du Workshop : le seul endroit qui sait où sont le programme, le dépôt et les données (7 déc. 2026).
// Le Workshop est le programme exportable du Grok Engine : il ne garde aucune donnée dans son dossier.
// Config réelle : <racine>/Databases/Taches/workshop.json (hors git), ou le fichier donné par WORKSHOP_CONFIG.
// Clés lues : racine, donnees, classeur, projets, catalogue, cles, scene, port, outils. Chemins relatifs = relatifs à la racine.
// Sans config : racine = un dossier au-dessus du programme, données dans <programme>/data (dossier neuf, vide).
//   PROGRAMME / PROGRAMME_REL : le dossier du Workshop (absolu / relatif à la racine, avec des « / »).
//   DONNEES_DEFAUT : le dossier réel des données (taches.db, journal.txt, pokes.jsonl, reveils.json, exports...).
//   donnees()      : idem, mais la variable GROK_DONNEES peut le remplacer (essais seulement).
//   donneesEssai() : le dossier d'essai demandé (GROK_DONNEES), ou '' pour le vrai dossier.
//   CLASSEUR       : la base des règles d'équipe (classeur.db).
//   commande(rel)  : « node <PROGRAMME_REL>/<rel> », la ligne que les bots tapent depuis la racine.
const fs = require('fs');
const path = require('path');
const PROGRAMME = path.resolve(__dirname, '..');
// Programme sous Outils/Workshop/ ou Workshop/Interface/ : remonter jusqu'à Catalog/.
function racineDeduite(depart) {
  let cur = depart;
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(cur, 'Catalog'))) return cur;
    const p = path.dirname(cur); if (p === cur) break; cur = p;
  }
  return path.resolve(PROGRAMME, '..');
}
const RACINE_DEDUITE = racineDeduite(PROGRAMME);
function lireConfig() {
  const candidats = [process.env.WORKSHOP_CONFIG, path.join(RACINE_DEDUITE, 'Databases', 'Taches', 'workshop.json'), path.join(RACINE_DEDUITE, 'Database', 'Taches', 'workshop.json'), path.join(PROGRAMME, 'workshop.json')].filter(Boolean);
  for (const f of candidats) {
    try { return Object.assign(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), { _fichier: path.resolve(f) }); } catch (e) { if (e.code !== 'ENOENT') throw new Error('config du Workshop illisible (' + f + ') : ' + e.message); }
  }
  return { _fichier: '' };
}
const CONFIG = lireConfig();
const ENGINE = path.resolve(RACINE_DEDUITE, CONFIG.racine || '.');
const RACINE = ENGINE;
const depuisRacine = (v, defaut) => path.resolve(ENGINE, v || defaut);
const PROGRAMME_REL = path.relative(ENGINE, PROGRAMME).split(path.sep).join('/');
const DONNEES_DEFAUT = CONFIG._fichier ? depuisRacine(CONFIG.donnees, 'Databases/Taches') : path.join(PROGRAMME, 'data');
const CLASSEUR = CONFIG._fichier ? depuisRacine(CONFIG.classeur, 'Databases/Classeur/classeur.db') : path.join(DONNEES_DEFAUT, 'classeur.db');
const SCENE = CONFIG._fichier ? depuisRacine(CONFIG.scene, path.join(DONNEES_DEFAUT, 'scene')) : path.join(DONNEES_DEFAUT, 'scene');
function donneesEssai() { return process.env.GROK_DONNEES || ''; }
function donnees() { return path.resolve(donneesEssai() || DONNEES_DEFAUT); }
const programme = (...p) => path.join(PROGRAMME, ...p);
// Réglage propre à l'installation (clé de workshop.json, ou de son fichier <nom>.json à côté) : la config gagne ; sinon le fichier
// Database/Taches/<nom>.json (hors git) ; sinon le défaut neutre du programme. Le programme exporté n'en contient aucun.
const dossierConfig = () => CONFIG._fichier ? path.dirname(CONFIG._fichier) : path.join(ENGINE, 'Databases', 'Taches');
function reglage(nom, defaut) {
  // Essais : GROK_REGLAGE_<NOM> = le réglage en JSON, prioritaire (aucun fichier de l'installation n'est lu).
  const essai = process.env['GROK_REGLAGE_' + String(nom).toUpperCase().replace(/[^A-Z0-9]/g, '_')];
  if (essai) return JSON.parse(essai);
  if (CONFIG[nom] !== undefined) return CONFIG[nom];
  try { return JSON.parse(fs.readFileSync(path.join(dossierConfig(), nom + '.json'), 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code !== 'ENOENT') throw new Error('réglage ' + nom + ' illisible : ' + e.message); }
  return defaut;
}
// Chemin d'un fichier propre à l'installation (clé de la config, sinon Database/Taches/<defaut>) ; '' si la clé vaut false (aucun fichier).
function fichierReglage(nom, defaut) { const v = CONFIG[nom]; if (v === false || v === '') return ''; return v ? path.resolve(ENGINE, v) : path.join(dossierConfig(), defaut); }
const commande = rel => 'node ' + PROGRAMME_REL + '/' + rel;
module.exports = { ENGINE, RACINE, PROGRAMME, PROGRAMME_REL, CONFIG, DONNEES_DEFAUT, CLASSEUR, SCENE, donnees, donneesEssai, programme, commande, reglage, fichierReglage };
// Ligne de commande (scripts PowerShell) : node chemins.js donnees|programme|classeur|racine -> le chemin absolu, seul sur sa ligne.
if (require.main === module) {
  const v = { donnees: donnees(), programme: PROGRAMME, classeur: CLASSEUR, racine: ENGINE, scene: SCENE }[process.argv[2]];
  if (!v) { console.error('usage : node chemins.js donnees|programme|classeur|racine|scene'); process.exitCode = 2; } else console.log(v);
}
