'use strict';
// Nom du jeu (T-000828, Shift Left) : le vrai nom du jeu est la seule source du nom d'un projet de jeu.
// La clé, le dossier (Productions/Games/<Nom-Du-Jeu>), le slug et le dépôt <organisation>/<slug> se calculent depuis --nom-jeu,
// jamais depuis l'événement (concours, game jam). Un mot de concours dans la clé, le nom, le dossier ou le dépôt est refusé,
// sauf dérogation explicite de Proprietaire (--nom-confirme --qui proprietaire), tracée dans game.manifest.json.
//
//   node Tools/Workshop/Core/nom-jeu.js appliquer <clé>   propage le manifeste vers ProjectSettings.asset (Unity), README.md et le dépôt
//   node Tools/Workshop/Core/nom-jeu.js verifier <clé>    vérifie manifeste, ProjectSettings.asset, README.md et dépôt (code 4 si écart)
//   node Tools/Workshop/Core/nom-jeu.js porte <clé> [--pour unity|github]   porte d'entrée : refuse tant que le manifeste n'est pas validé
//   node Tools/Workshop/Core/nom-jeu.js manifeste <clé> --nom-jeu "<vrai nom>" [--evenement "<concours>"] --qui <qui> [--nom-confirme]
//                                                   écrit le manifeste d'un projet DÉJÀ inscrit (sans renommer son dossier ni changer sa clé)
//   node Tools/Workshop/Core/nom-jeu.js depot-github <clé> [--prive] [--pousser] [--qui <qui>]
//                                                   crée le dépôt GitHub du projet : passe la porte, puis « gh repo create <manifeste.depot> »
//                                                   (le nom vient du manifeste, jamais d'un nom choisi) ; c'est le seul chemin documenté
//
// Manifeste : <dossier du projet>/game.manifest.json
//   { format, cle, nom_jeu, slug, societe, identifiant, depot, evenement, dossier, ecrit, ecrit_par, derogation, historique }
const fs = require('fs');
const path = require('path');
const CH = require('./chemins.js');
const { spawnSync } = require('child_process');
const { ENGINE } = require('./chemins.js');

const SOCIETE = CH.reglage('societe', 'Studio');
const ORGANISATION = CH.reglage('organisation', 'studio');
const FICHIER = 'game.manifest.json';
// jam (donc mega-jam, megajam, game-jam, gamejam), hackathon, contest, concours, program, programme, event.
const MOTS_CONCOURS = ['jam', 'hackathon', 'contest', 'concours', 'programme', 'program', 'event'];
const MOTS_AFFICHES = 'jam, mega-jam, hackathon, contest, concours, program, programme, event, game-jam';

const usage = m => Object.assign(new Error(m), { code_sortie: 2, statut: 400 });
const refus = m => Object.assign(new Error(m), { code_sortie: 4, statut: 409 });
const texte = v => v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim();
const sansAccents = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Racine des dossiers de projet. Essais seulement : quand la semence est une semence d'essai (GROK_PROJETS), les dossiers
// vivent sous GROK_RACINE_PROJETS, sinon sous GROK_DONNEES, pour ne jamais écrire dans le vrai Grok_Engine.
function racine() {
  if (process.env.GROK_RACINE_PROJETS) return path.resolve(process.env.GROK_RACINE_PROJETS);
  if (process.env.GROK_PROJETS && process.env.GROK_DONNEES) return path.resolve(process.env.GROK_DONNEES);
  return ENGINE;
}
const normal = p => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');

function slugDe(nom) {
  return sansAccents(nom).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
// « Station Invaders » -> « Station-Invaders » ; un mot tout en majuscules (PICO, LFG) le reste.
function nomDossierDe(nom) {
  return sansAccents(nom).split(/[^A-Za-z0-9]+/).filter(Boolean)
    .map(m => (m.length > 1 && m === m.toUpperCase()) ? m : m.charAt(0).toUpperCase() + m.slice(1)).join('-');
}
function identifiantDe(slug) { return CH.reglage('domaine', 'com.studio') + '.' + slug.replace(/-/g, ''); }
function depotDe(slug) { return ORGANISATION + '/' + slug; }

// Mots de concours trouvés dans les valeurs données ({ quoi: valeur }). Comparaison sans accents, sans casse, sans séparateurs.
function motsConcours(valeurs) {
  const trouves = [];
  for (const [quoi, v] of Object.entries(valeurs)) {
    if (!texte(v)) continue;
    const n = sansAccents(v).toLowerCase().replace(/[^a-z0-9]/g, '');
    const mots = MOTS_CONCOURS.filter(m => n.includes(m));
    if (mots.length) trouves.push({ quoi, valeur: String(v), mots: [...new Set(mots.map(m => m === 'programme' ? 'programme' : m))] });
  }
  return trouves;
}
function messageConcours(trouves) {
  return 'nom de concours refusé : ' + trouves.map(t => t.quoi + ' « ' + t.valeur + ' » contient « ' + t.mots.join(' », « ') + ' »').join(' ; ')
    + '. Donne le vrai nom du jeu (--nom-jeu "<vrai nom du jeu>") et mets le concours dans --evenement "<concours>". '
    + 'Mots bloqués : ' + MOTS_AFFICHES + '. Seul Proprietaire peut confirmer un tel nom : --nom-confirme --qui proprietaire (tracé dans ' + FICHIER + ').';
}
const estProprietaire = qui => require('./etats.js').ROLES.proprietaire.qui.includes(String(qui || '').trim().toLowerCase());

// Vérifie la dérogation : --nom-confirme seulement par Proprietaire. -> null ou l'objet dérogation.
function derogation(trouves, o, qui) {
  if (!trouves.length) return null;
  if (!o.nom_confirme) throw refus(messageConcours(trouves));
  if (!estProprietaire(qui)) throw refus('--nom-confirme : seul Proprietaire (ou le Workshop en son nom) peut confirmer un nom qui contient un mot de concours ; « ' + (qui || '') + ' » ne le peut pas. ' + messageConcours(trouves));
  return { qui: String(qui).trim().toLowerCase(), quand: new Date().toISOString(), mots: trouves.map(t => t.quoi + ' : ' + t.valeur + ' (' + t.mots.join(', ') + ')') };
}

// ---------- Inscription ----------
// o : options de projet ajouter. -> { cle, nom, dossier, slug, evenement, derogation } calculés, ou refus.
function preparerInscription(o) {
  const nomJeu = texte(o.nom_jeu);
  if (!nomJeu) throw usage('--nom-jeu requis : le vrai nom du jeu (jamais le nom d\'un concours ou d\'un game jam). '
    + 'La clé, le dossier Productions/Games/<Nom-Du-Jeu> et le dépôt se calculent à partir de lui. Le concours, s\'il y en a un, va dans --evenement "<concours>".');
  const slug = slugDe(nomJeu);
  if (!slug || !/^[a-z0-9]/.test(slug)) throw usage('--nom-jeu : « ' + nomJeu + ' » ne donne aucune clé valide (lettres ou chiffres requis)');
  const cleDonnee = texte(o.cle) ? String(o.cle).trim().toLowerCase() : null;
  if (cleDonnee && cleDonnee !== slug) {
    const t = motsConcours({ 'clé': cleDonnee });
    throw refus('la clé se calcule à partir de --nom-jeu : « ' + slug + ' » pour « ' + nomJeu + ' », pas « ' + cleDonnee + ' »'
      + (t.length ? ' (qui contient un mot de concours)' : '') + '. Omets la clé ou donne « ' + slug + ' ».');
  }
  const folder=nomDossierDe(nomJeu);
  const current='Productions/Games/'+folder, former='Jeux/'+folder;
  const dossier=!fs.existsSync(require('../../../Launcher/Storage/studio').resoudre(racine(),current))&&fs.statSync(require('../../../Launcher/Storage/studio').resoudre(racine(),former),{throwIfNoEntry:false})?.isDirectory() ? former : current;
  const dossierDonne = texte(o.dossier) ? normal(o.dossier).replace(/^\.\//, '') : null;
  if (dossierDonne && dossierDonne.toLowerCase() !== dossier.toLowerCase()) {
    throw refus('le dossier se calcule à partir de --nom-jeu : « ' + dossier + ' » pour « ' + nomJeu + ' », pas « ' + dossierDonne + ' ». Omets --dossier ou donne « ' + dossier + ' ».');
  }
  const nomDonne = texte(o.nom);
  if (nomDonne && nomDonne !== nomJeu) throw refus('--nom « ' + nomDonne + ' » diffère de --nom-jeu « ' + nomJeu + ' » : le nom du projet est le vrai nom du jeu. Omets --nom.');
  const depotGit = texte(o.depot_git);
  const trouves = motsConcours({ 'clé': slug, 'nom du jeu': nomJeu, 'dossier': dossier, 'dépôt': depotGit, 'dépôt GitHub': depotDe(slug) });
  const d = derogation(trouves, o, o.qui);
  return { cle: slug, nom: nomJeu, dossier, slug, evenement: texte(o.evenement), derogation: d };
}

function cheminManifeste(dossier) { return path.join(require('../../../Launcher/Storage/studio').resoudre(racine(), normal(dossier)), FICHIER); }
function lireManifeste(dossier) {
  if (!dossier) return null;
  const f = cheminManifeste(dossier);
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); }
  catch (e) { throw refus(FICHIER + ' illisible (' + normal(dossier) + '/' + FICHIER + ') : ' + e.message); }
}
function ecrireManifeste(dossier, m) {
  const f = cheminManifeste(dossier);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(m, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, f);
  return f;
}
// Écrit le manifeste à l'inscription. p : résultat de preparerInscription ; depotGit : dépôt git local retenu.
function inscrire(p, o, depotGit) {
  const quand = new Date().toISOString(), qui = String(o.qui || '').trim().toLowerCase();
  const historique = [{ quand, qui, action: 'inscription', note: 'projet ' + p.cle + ' inscrit sous le nom du jeu « ' + p.nom + ' »' + (p.evenement ? ' (événement : ' + p.evenement + ')' : '') }];
  if (p.derogation) historique.push({ quand: p.derogation.quand, qui: p.derogation.qui, action: 'nom-confirme', note: 'dérogation de Proprietaire : ' + p.derogation.mots.join(' ; ') });
  const m = { format: 1, cle: p.cle, nom_jeu: p.nom, slug: p.slug, societe: SOCIETE, identifiant: identifiantDe(p.slug), depot: depotDe(p.slug),
    evenement: p.evenement, dossier: p.dossier, depot_git: depotGit || null, ecrit: quand, ecrit_par: qui, derogation: p.derogation, historique };
  ecrireManifeste(p.dossier, m);
  return m;
}

// Changement ultérieur de dossier ou de dépôt : refusé si le nouveau chemin (ou le nom) contient un mot de concours,
// pour tout projet ; dérogation --nom-confirme --qui proprietaire tracée dans le manifeste s'il existe, sinon rendue à l'appelant.
function verifierChangement(projet, champ, valeur, o) {
  o = o || {};
  const trouves = motsConcours({ [champ]: valeur });
  const d = derogation(trouves, { nom_confirme: o.nom_confirme }, o.qui);
  if (d && projet && projet.dossier) {
    const m = lireManifeste(projet.dossier);
    if (m) { m.historique = Array.isArray(m.historique) ? m.historique : []; m.historique.push({ quand: d.quand, qui: d.qui, action: 'nom-confirme', note: 'dérogation de Proprietaire (' + champ + ') : ' + d.mots.join(' ; ') }); ecrireManifeste(projet.dossier, m); }
  }
  return d;
}

// ---------- Lecture du projet ----------
function projetDe(cle) {
  const P = require('./projets.js'), T = require('./taches.js');
  const db = T.ouvrir();
  const p = P.lire(db, cle);
  if (!p) throw refus('projet inconnu : « ' + (cle || '') + ' » (taches.js projets)');
  return p;
}
function dossierAbsolu(p) { return require('../../../Launcher/Storage/studio').resoudre(racine(), normal(p.dossier || '.')); }

function trouverUnity(dossier) {
  for (const c of [path.join(dossier, 'ProjectSettings', 'ProjectSettings.asset'), path.join(dossier, 'Unity', 'ProjectSettings', 'ProjectSettings.asset')]) if (fs.existsSync(c)) return c;
  return null;
}
function lireUnity(f) {
  const s = fs.readFileSync(f, 'utf8');
  const g = re => { const m = s.match(re); return m ? m[1].trim() : null; };
  return { companyName: g(/^  companyName:[ \t]*(.*)$/m), productName: g(/^  productName:[ \t]*(.*)$/m),
    android: g(/^  applicationIdentifier:\s*\r?\n    Android:[ \t]*(.*)$/m) };
}
function ecrireUnity(f, m) {
  let s = fs.readFileSync(f, 'utf8');
  s = s.replace(/^(  companyName:).*$/m, '$1 ' + m.societe);
  s = s.replace(/^(  productName:).*$/m, '$1 ' + m.nom_jeu);
  if (/^  applicationIdentifier:\s*\r?\n    Android:/m.test(s)) s = s.replace(/^(  applicationIdentifier:\s*\r?\n    Android:)[^\r\n]*$/m, '$1 ' + m.identifiant);
  fs.writeFileSync(f, s, 'utf8');
}
function titreReadme(s) { const m = s.replace(/^\uFEFF/, '').match(/^#[ \t]+(.+?)[ \t]*$/m); return m ? m[1] : null; }
function git(dir, args) { const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true }); return { code: r.status, out: (r.stdout || '').trim() }; }
// Dépôt propre au projet (un .git dans son dossier) et nom du dépôt distant origin, s'il y en a un.
function depotPropre(dossier) {
  if (!fs.existsSync(path.join(dossier, '.git'))) return null;
  const r = git(dossier, ['remote', 'get-url', 'origin']);
  if (r.code !== 0 || !r.out) return { origine: null, nom: null };
  const m = r.out.replace(/\.git$/, '').match(/([^/:]+)\/([^/:]+)$/);
  return { origine: r.out, proprietaire: m ? m[1] : null, nom: m ? m[2] : null };
}

// Écarts entre le manifeste et ce qu'il doit contenir / ce que portent les fichiers.
function ecarts(p, m) {
  const E = [];
  const attendus = { societe: SOCIETE, slug: slugDe(m.nom_jeu || ''), identifiant: identifiantDe(slugDe(m.nom_jeu || '')), depot: depotDe(slugDe(m.nom_jeu || '')) };
  for (const [k, v] of Object.entries(attendus)) if (m[k] !== v) E.push(FICHIER + ' : ' + k + ' = « ' + m[k] +' », attendu « ' + v + ' »');
  if (!texte(m.nom_jeu)) E.push(FICHIER + ' : nom_jeu manquant');
  if (m.cle !== p.cle) E.push(FICHIER + ' : cle = « ' + m.cle + ' », projet « ' + p.cle + ' »');
  if (normal(m.dossier).toLowerCase() !== normal(p.dossier).toLowerCase()) E.push(FICHIER + ' : dossier = « ' + m.dossier + ' », registre « ' + p.dossier + ' »');
  // Projet déjà inscrit avant T-000828 et doté d'un manifeste après coup (adopte) : son dossier et le nom du registre sont
  // hérités (migration plus tard, hors périmètre) ; ils sont notés dans dossier_herite / nom_registre_herite, sans être un écart
  // tant qu'ils n'ont pas changé. Le nom du jeu, le slug et le dépôt GitHub restent ceux du vrai nom.
  const herite = !!m.adopte;
  if (p.nom !== m.nom_jeu && !(m.derogation) && !(herite && p.nom === m.nom_registre_herite)) E.push('registre : nom « ' + p.nom +' » différent du nom du jeu « ' + m.nom_jeu + ' »');
  const dossierHerite = herite && normal(m.dossier_herite).toLowerCase() === normal(p.dossier).toLowerCase();
  const concours = motsConcours(dossierHerite ? { 'nom du jeu': m.nom_jeu, 'slug': m.slug, 'dépôt': m.depot }
    : { 'nom du jeu': m.nom_jeu, 'slug': m.slug, 'dossier': m.dossier, 'dépôt': m.depot });
  if (concours.length && !m.derogation) E.push(messageConcours(concours));
  const d = dossierAbsolu(p);
  const u = trouverUnity(d);
  if (u) {
    const x = lireUnity(u), rel = normal(path.relative(racine(), u));
    if (x.productName !== m.nom_jeu) E.push(rel + ' : productName = « ' + x.productName + ' », attendu « ' + m.nom_jeu + ' »');
    if (x.companyName !== m.societe) E.push(rel + ' : companyName = « ' + x.companyName + ' », attendu « ' + m.societe + ' »');
    if (x.android !== null && x.android !== m.identifiant) E.push(rel + ' : applicationIdentifier Android = « ' + x.android + ' », attendu « ' + m.identifiant + ' »');
  }
  const rd = path.join(d, 'README.md');
  if (fs.existsSync(rd)) {
    const t = titreReadme(fs.readFileSync(rd, 'utf8'));
    if (t !== m.nom_jeu) E.push(normal(p.dossier) + '/README.md : titre = « ' + t + ' », attendu « ' + m.nom_jeu + ' »');
  }
  const g = depotPropre(d);
  if (g && g.nom && g.nom.toLowerCase() !== m.slug.toLowerCase()) E.push('dépôt origin « ' + g.origine + ' » : nom « ' + g.nom + ' », attendu « ' + m.slug + ' » (' + m.depot + ')');
  return E;
}

function verifier(cle) {
  const p = projetDe(cle);
  const m = lireManifeste(p.dossier);
  if (!m) return { ok: false, cle: p.cle, manifeste: false, ecarts: ['aucun ' + FICHIER + ' dans ' + (p.dossier || '(sans dossier)') + ' : inscris le projet avec --nom-jeu, ou crée le manifeste'] };
  const E = ecarts(p, m);
  return { ok: E.length === 0, cle: p.cle, manifeste: true, nom_jeu: m.nom_jeu, ecarts: E };
}

function appliquer(cle) {
  const p = projetDe(cle);
  const m = lireManifeste(p.dossier);
  if (!m) throw refus('aucun ' + FICHIER + ' dans ' + (p.dossier || '(sans dossier)') + ' : rien à propager');
  const concours = motsConcours({ 'nom du jeu': m.nom_jeu, 'slug': m.slug, 'dossier': m.dossier, 'dépôt': m.depot });
  if (concours.length && !m.derogation) throw refus(messageConcours(concours));
  const d = dossierAbsolu(p), faits = [];
  const u = trouverUnity(d);
  if (u) { ecrireUnity(u, m); faits.push(normal(path.relative(racine(), u))); }
  const rd = path.join(d, 'README.md');
  if (fs.existsSync(rd)) {
    const s = fs.readFileSync(rd, 'utf8');
    const n = /^(\uFEFF?)#[ \t]+.*$/m.test(s) ? s.replace(/^(\uFEFF?)#[ \t]+.*$/m, '$1# ' + m.nom_jeu) : '# ' + m.nom_jeu + '\n\n' + s;
    if (n !== s) fs.writeFileSync(rd, n, 'utf8');
  } else fs.writeFileSync(rd, '# ' + m.nom_jeu + '\n', 'utf8');
  faits.push(normal(p.dossier) + '/README.md');
  const g = depotPropre(d);
  if (g && g.nom && g.proprietaire === ORGANISATION && g.nom.toLowerCase() !== m.slug.toLowerCase()) {
    const neuf = g.origine.replace(/[^/:]+(\.git)?$/, m.slug + (/\.git$/.test(g.origine) ? '.git' : ''));
    if (git(d, ['remote', 'set-url', 'origin', neuf]).code === 0) faits.push('origin -> ' + neuf);
  }
  const v = verifier(p.cle);
  return { cle: p.cle, applique: faits, verification: v };
}

// Porte d'entrée : création d'un projet Unity ou d'un dépôt GitHub refusée tant que le manifeste n'est pas validé.
function porte(cle, pour) {
  const p = projetDe(cle);
  const quoi = pour === 'github' ? 'dépôt GitHub' : pour === 'unity' ? 'projet Unity' : 'projet Unity ou dépôt GitHub';
  const m = p.dossier ? lireManifeste(p.dossier) : null;
  if (!m) throw refus('création du ' + quoi + ' refusée : le projet ' + p.cle + ' n\'a pas de ' + FICHIER + ' validé. Inscris-le avec le vrai nom du jeu (--nom-jeu) ; '
    + 's\'il est déjà inscrit, crée son manifeste : node Tools/Workshop/Core/nom-jeu.js manifeste ' + p.cle + ' --nom-jeu "<vrai nom du jeu>" --qui <qui>.');
  const v = verifier(p.cle);
  if (!v.ok) throw refus('création du ' + quoi + ' refusée : ' + FICHIER + ' du projet ' + p.cle + ' n\'est pas validé : ' + v.ecarts.join(' ; '));
  return { ok: true, cle: p.cle, nom_jeu: m.nom_jeu, depot: m.depot, identifiant: m.identifiant };
}

// Alias d'un projet (projet ajouter --alias a,b) : contrôlés comme la clé. Un alias est un autre nom sous lequel le projet
// est appelé et retrouvé ; un alias de concours (pico-space-program, megajam2026) ramènerait le nom du concours.
// -> null ou la dérogation de Proprietaire.
function verifierAlias(alias, o) {
  o = o || {};
  const valeurs = {};
  for (const a of alias || []) valeurs['alias « ' + a + ' »'] = a;
  return derogation(motsConcours(valeurs), { nom_confirme: o.nom_confirme }, o.qui);
}

// Manifeste d'un projet déjà inscrit (avant T-000828) : écrit <dossier>/game.manifest.json avec le vrai nom du jeu,
// sans renommer le dossier, sans changer la clé ni le nom du registre. Le dossier hérité est noté, pas contrôlé comme un
// nouveau nom ; le vrai nom du jeu, lui, est contrôlé (mot de concours refusé, sauf --nom-confirme --qui proprietaire).
function creerManifeste(cle, o) {
  o = o || {};
  const qui = String(o.qui || '').trim().toLowerCase();
  if (!qui) throw usage('--qui requis (qui crée le manifeste)');
  const p = projetDe(cle);
  if (!p.dossier) throw refus('le projet ' + p.cle + ' n\'a pas de dossier : pas de ' + FICHIER + ' à écrire');
  if (fs.existsSync(cheminManifeste(p.dossier))) throw refus(normal(p.dossier) + '/' + FICHIER + ' existe déjà : vérifie-le avec node Tools/Workshop/Core/nom-jeu.js verifier ' + p.cle);
  const nomJeu = texte(o.nom_jeu);
  if (!nomJeu) throw usage('--nom-jeu requis : le vrai nom du jeu (jamais le nom d\'un concours ou d\'un game jam). Le concours, s\'il y en a un, va dans --evenement "<concours>".');
  const slug = slugDe(nomJeu);
  if (!slug || !/^[a-z0-9]/.test(slug)) throw usage('--nom-jeu : « ' + nomJeu + ' » ne donne aucun slug valide (lettres ou chiffres requis)');
  const d = derogation(motsConcours({ 'nom du jeu': nomJeu, 'slug': slug, 'dépôt GitHub': depotDe(slug) }), { nom_confirme: o.nom_confirme }, qui);
  const quand = new Date().toISOString();
  const dossier = normal(p.dossier);
  const historique = [{ quand, qui, action: 'manifeste-projet-inscrit', note: 'manifeste créé pour le projet déjà inscrit ' + p.cle + ' sous le vrai nom du jeu « ' + nomJeu + ' » ; dossier hérité ' + dossier + ' conservé (non renommé)' }];
  if (d) historique.push({ quand: d.quand, qui: d.qui, action: 'nom-confirme', note: 'dérogation de Proprietaire : ' + d.mots.join(' ; ') });
  const m = { format: 1, cle: p.cle, nom_jeu: nomJeu, slug, societe: SOCIETE, identifiant: identifiantDe(slug), depot: depotDe(slug),
    evenement: texte(o.evenement), dossier, depot_git: p.depot_git || null, ecrit: quand, ecrit_par: qui, derogation: d,
    adopte: true, dossier_herite: dossier, nom_registre_herite: p.nom, historique };
  ecrireManifeste(dossier, m);
  return m;
}

function gitDepot(d, args) { const r = spawnSync('git', ['-C', d, ...args], { encoding: 'utf8', windowsHide: true }); return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() }; }

// Création du dépôt GitHub d'un projet : le passage par la porte est obligatoire ici, là où le dépôt se crée.
// Le nom du dépôt est celui du manifeste (<organisation>/<slug du vrai nom>), jamais un nom choisi.
// o : { prive, pousser, nom (refusé s'il diffère du manifeste), qui }. GROK_GH (essais) remplace l'exécutable gh.
function creerDepotGitHub(cle, o) {
  o = o || {};
  const g = porte(cle, 'github');
  const p = projetDe(cle);
  const m = lireManifeste(p.dossier);
  if (texte(o.nom) && String(o.nom).trim().replace(/^.*\//, '').toLowerCase() !== m.slug.toLowerCase())
    throw refus('le nom du dépôt vient du ' + FICHIER + ' : « ' + m.depot + ' », pas « ' + o.nom + ' ». Omets le nom.');
  const d = dossierAbsolu(p);
  if (!fs.existsSync(d)) throw refus('dossier du projet introuvable : ' + normal(p.dossier));
  const gh = process.env.GROK_GH || 'gh';
  const args = ['repo', 'create', m.depot, o.prive ? '--private' : '--public', '--source', '.', '--remote', 'origin'];
  if (o.pousser) args.push('--push');
  const etapes = [];
  if (!fs.existsSync(path.join(d, '.git'))) {
    let r = gitDepot(d, ['init', '-b', 'main']);
    if (r.code !== 0) throw refus('git init : ' + r.out);
    etapes.push('git init -b main');
  }
  if (gitDepot(d, ['rev-parse', '--verify', 'HEAD']).code !== 0) {
    let r = gitDepot(d, ['add', '.']);
    if (r.code !== 0) throw refus('git add : ' + r.out);
    r = gitDepot(d, ['-c', 'user.name=' + SOCIETE, '-c', 'user.email=' + CH.reglage('courriel', 'studio@example.invalid'), 'commit', '-m', m.nom_jeu + ' : initial project files']);
    if (r.code !== 0) throw refus('git commit : ' + r.out);
    etapes.push('git add . ; git commit');
  }
  // Un faux gh d'essai (.js) est lancé par node ; le vrai gh est un exécutable.
  const r = /\.js$/i.test(gh) ? spawnSync(process.execPath, [gh, ...args], { cwd: d, encoding: 'utf8', windowsHide: true })
    : spawnSync(gh, args, { cwd: d, encoding: 'utf8', windowsHide: true });
  if (r.error) throw refus('gh introuvable (' + gh + ') : ' + r.error.message);
  if (r.status !== 0) throw refus('gh ' + args.slice(0, 3).join(' ') + ' a échoué (code ' + r.status + ') : ' + String(r.stderr || r.stdout || '').trim());
  const quand = new Date().toISOString();
  m.historique = Array.isArray(m.historique) ? m.historique : [];
  m.historique.push({ quand, qui: String(o.qui || '').trim().toLowerCase() || null, action: 'depot-github', note: 'dépôt GitHub ' + m.depot + ' créé par nom-jeu.js depot-github (porte franchie)' });
  ecrireManifeste(p.dossier, m);
  return { cle: p.cle, nom_jeu: m.nom_jeu, depot: m.depot, dossier: normal(p.dossier), etapes, commande: 'gh ' + args.join(' '), sortie: String(r.stdout || '').trim() };
}

// Contrôle au « finir » : seulement pour un projet muni d'un manifeste. -> null si rien à contrôler.
function controleFinir(cle) {
  try {
    const P = require('./projets.js'), T = require('./taches.js');
    const p = P.lire(T.ouvrir(), cle);
    if (!p || !p.dossier || !fs.existsSync(cheminManifeste(p.dossier))) return null;
    return verifier(p.cle);
  } catch (e) { return { ok: false, cle, ecarts: [String(e.message).split('\n')[0]] }; }
}


// Identité visible (T-000856) : le nom montré est le vrai nom du jeu (game.manifest.json, sinon nom_jeu de la semence),
// distinct de l'événement (concours) et de la clé héritée. Le nom du registre, les alias et les chemins ne changent pas.
function identite(projet) {
  const cle = projet && projet.cle ? String(projet.cle) : null;
  const registre = texte(projet && projet.nom) || cle;
  let m = null;
  if (projet && projet.dossier) {
    try { m = lireManifeste(projet.dossier); } catch (e) { m = null; }
  }
  if (m && m.cle && cle && String(m.cle).trim().toLowerCase() !== String(cle).trim().toLowerCase()) m = null;
  let seed = null;
  try {
    const f = require(require('./installation').resolve('Launcher/Projects')).fichierSeed();
    const o = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    const L = Array.isArray(o && o.projets) ? o.projets : [];
    seed = L.find(p => String(p && p.cle || '').trim().toLowerCase() === String(cle || '').toLowerCase()) || null;
  } catch (e) { seed = null; }
  const nomJeu = texte(m && m.nom_jeu) || texte(seed && seed.nom_jeu) || null;
  let evenement = null;
  if (m && Object.prototype.hasOwnProperty.call(m, 'evenement')) evenement = texte(m.evenement);
  else if (seed && Object.prototype.hasOwnProperty.call(seed, 'evenement')) evenement = texte(seed.evenement);
  return { cle, nom_registre: registre, nom_jeu: nomJeu, evenement, nom_visible: nomJeu || registre };
}
module.exports = { SOCIETE, FICHIER, MOTS_CONCOURS, racine, slugDe, nomDossierDe, identifiantDe, depotDe, motsConcours, preparerInscription, inscrire,
  lireManifeste, cheminManifeste, verifierChangement, verifier, appliquer, porte, controleFinir, verifierAlias, creerManifeste, creerDepotGitHub, identite };

if (require.main === module) {
  const a = process.argv.slice(2), cmd = a[0], cle = a[1];
  try {
    if (cmd === 'appliquer' && cle) {
      const r = appliquer(cle);
      console.log(r.cle + ' : appliqué à ' + r.applique.join(', '));
      if (!r.verification.ok) { console.error('vérification : ' + r.verification.ecarts.join(' ; ')); process.exitCode = 4; }
      else console.log('vérification : OK (' + r.verification.nom_jeu + ')');
    } else if (cmd === 'verifier' && cle) {
      const r = verifier(cle);
      if (r.ok) console.log(r.cle + ' : nom du jeu « ' + r.nom_jeu + ' » vérifié (' + FICHIER + ', Unity, README.md, dépôt)');
      else { console.error(r.cle + ' : ' + r.ecarts.join(' ; ')); process.exitCode = 4; }
    } else if (cmd === 'porte' && cle) {
      const i = a.indexOf('--pour');
      const r = porte(cle, i >= 0 ? a[i + 1] : null);
      console.log(r.cle + ' : porte ouverte, nom du jeu « ' + r.nom_jeu + ' », dépôt ' + r.depot);
    } else if (cmd === 'manifeste' && cle) {
      const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
      const m = creerManifeste(cle, { nom_jeu: opt('--nom-jeu'), evenement: opt('--evenement'), qui: opt('--qui'), nom_confirme: a.includes('--nom-confirme') });
      console.log(m.cle + ' : ' + normal(m.dossier) + '/' + FICHIER + ' écrit, nom du jeu « ' + m.nom_jeu + ' », dépôt ' + m.depot + ' (dossier hérité conservé)');
      const v = verifier(m.cle);
      if (v.ok) console.log('vérification : OK'); else console.log('vérification : ' + v.ecarts.join(' ; ') + ' (node Tools/Workshop/Core/nom-jeu.js appliquer ' + m.cle + ')');
    } else if (cmd === 'depot-github' && cle) {
      const opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
      const libres = a.slice(2).filter((x, i, L) => !x.startsWith('--') && !(i > 0 && L[i - 1] === '--qui'));
      const r = creerDepotGitHub(cle, { prive: a.includes('--prive'), pousser: a.includes('--pousser'), qui: opt('--qui'), nom: libres[0] });
      for (const e of r.etapes) console.log(e);
      console.log(r.commande);
      if (r.sortie) console.log(r.sortie);
      console.log(r.cle + ' : dépôt GitHub ' + r.depot + ' créé pour « ' + r.nom_jeu + ' »');
    } else { console.error('usage : nom-jeu.js appliquer <clé> | verifier <clé> | porte <clé> [--pour unity|github] | manifeste <clé> --nom-jeu "<vrai nom>" [--evenement "<concours>"] --qui <qui> [--nom-confirme] | depot-github <clé> [--prive] [--pousser] [--qui <qui>]'); process.exitCode = 2; }
  } catch (e) { console.error(e.message); process.exitCode = e.code_sortie || 1; }
}
