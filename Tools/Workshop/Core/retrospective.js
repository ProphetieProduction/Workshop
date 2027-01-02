'use strict';
// Rétrospective de production et bilan professionnel réutilisable (T-000858).
// Bilan à la demande, en cours ou en fin de projet. Lecture seule des preuves locales :
// tâches et historique (taches.db ouvert en lecture seule), passes (durées), questions répondues et
// validations (décisions), commits git citant les tâches du projet, refus.
// Sortie : un aperçu local expurgé (bilan.md, orion.md, bilan.json) dans un dossier ignoré par git.
// Aucune transmission à Orion, aucune publication, aucune écriture dans la base, le canon ou les rôles.
// Rejouer la commande remplace l'aperçu du projet (un dossier par projet) : jamais de doublon.
//
// CLI : node Tools/Workshop/Core/retrospective.js --projet <clé> [--moment cours|fin] [--sortie <dossier>] [--json]
//       node Tools/Workshop/Core/retrospective.js --projets          (liste les projets connus de la base)
// Module : const R = require('./retrospective.js'); R.bilan({ projet, moment, depot, base })
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const ENGINE = require('./installation').root;
const BASE_DEFAUT = () => process.env.GROK_TACHES_DB || require('../../../Launcher/Storage/studio').resoudre(ENGINE, 'Databases/Taches/taches.db');
const SORTIE_DEFAUT = () => process.env.GROK_RETROSPECTIVE_SORTIE || require('../../../Launcher/Storage/studio').resoudre(ENGINE, 'Databases/Workshop/retrospectives');

const OUVERTS = new Set(['envoyee', 'recue', 'en-cours', 'bloquee']);
const PROGRAMMES = new Set(['genie', 'atelier', 'import', 'systeme']);
const ID_TACHE = /\b[TW]-\d{3,6}\b|\bP\d+\.\d+[a-z0-9]*\b/g;

// ---------- confidentialité ----------
const REGLES_EXPURGATION = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[clé privée expurgée]'],
  [/\b(?:sk|xai|ghp|gho|ghu|ghs|github_pat|xox[abpr])[-_][A-Za-z0-9_-]{8,}/g, '[clé expurgée]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[clé expurgée]'],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [expurgé]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[jeton expurgé]'],
  [/((?:mot de passe|password|passwd|pwd|secret|token|api[_ -]?key|clé(?: api)?)\s*[:=]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1[expurgé]'],
  [/(https?:\/\/[^\s"'<>]*[?&](?:token|key|secret|sig|signature|code)=)[^\s&"'<>]+/gi, '$1[expurgé]'],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[courriel expurgé]'],
  [/([A-Za-z]:\\Users\\)[^\\\s"']+/g, '$1[utilisateur]'],
  [/(\/(?:home|Users)\/)[^/\s"']+/g, '$1[utilisateur]'],
  [/\b(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, '[téléphone expurgé]'],
];
// Mentions signalées confidentielles : la ligne entière est retirée de l'aperçu.
const CONFIDENTIEL = /\bconfidentiel|\bconfidential|ne pas diffuser|ne pas publier/i;

function expurger(texte, compteur) {
  if (texte === null || texte === undefined) return '';
  let s = String(texte);
  for (const [re, remplacement] of REGLES_EXPURGATION) {
    s = s.replace(re, (...args) => {
      if (compteur) compteur.expurgations++;
      return remplacement.replace(/\$(\d)/g, (_, n) => args[Number(n)] ?? '');
    });
  }
  return s;
}
function ligneSure(texte, compteur, max = 220) {
  let s = String(texte ?? '').replace(/\s+/g, ' ').trim();
  if (CONFIDENTIEL.test(s)) { if (compteur) compteur.confidentielles++; return '[ligne confidentielle retirée]'; }
  s = expurger(s, compteur);
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

// ---------- utilitaires ----------
const iso = v => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
function dureeHumaine(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return 'durée absente';
  const s = Math.round(ms / 1000);
  if (s < 90) return s + ' s';
  const m = Math.round(s / 60);
  if (m < 90) return m + ' min';
  const h = ms / 3600000;
  if (h < 48) return h.toFixed(1).replace('.', ',') + ' h';
  return (h / 24).toFixed(1).replace('.', ',') + ' j';
}
function mediane(xs) {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y), m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function jourToronto(v) {
  const t = iso(v); if (t === null) return 'date absente';
  return new Intl.DateTimeFormat('fr-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function tableExiste(db, nom) {
  return !!db.prepare("select 1 from sqlite_master where type='table' and name=?").get(nom);
}
function colonnes(db, nom) {
  return new Set(db.prepare('pragma table_info(' + nom + ')').all().map(c => c.name));
}

// ---------- lecture des preuves ----------
function lireBase(base, projet) {
  const vide = absent => ({ absent, taches: [], historique: [], questions: [], validations: [], passes: [], projets: [] });
  if (!base || !fs.existsSync(base)) return vide(['base des tâches absente']);
  let db;
  try { db = new DatabaseSync(base, { readOnly: true }); }
  catch (e) { return vide(['base des tâches illisible : ' + e.message]); }
  try {
    const projets = tableExiste(db, 'projects') ? db.prepare('select cle, nom, dossier, public from projects').all() : [];
    if (!tableExiste(db, 'taches')) return { ...vide(['table taches absente']), projets };
    const absent = [];
    const taches = db.prepare('select * from taches where projet = ? order by n').all(projet);
    const ids = new Set(taches.map(t => t.id));
    const historique = tableExiste(db, 'historique')
      ? db.prepare('select h.* from historique h join taches t on t.id = h.tache where t.projet = ? order by h.id').all(projet)
      : (absent.push('historique des tâches absent'), []);
    let questions = [];
    if (tableExiste(db, 'questions')) {
      const cols = colonnes(db, 'questions');
      questions = db.prepare('select * from questions order by n').all().filter(q => {
        if (cols.has('tache') && q.tache && ids.has(q.tache)) return true;
        try { const s = JSON.parse(q.sujet || '[]'); return Array.isArray(s) && s.some(x => ids.has(String(x))); } catch { return false; }
      });
    } else absent.push('table des questions (décisions) absente');
    let validations = [];
    if (tableExiste(db, 'validations')) validations = db.prepare('select * from validations order by n').all().filter(v => v.tache && ids.has(v.tache));
    else absent.push('table des validations d\'outils absente');
    let passes = [];
    if (tableExiste(db, 'passes')) passes = db.prepare('select p.* from passes p join taches t on t.id = p.tache where t.projet = ? order by p.n').all(projet);
    else absent.push('table des passes (durées) absente');
    return { absent, taches, historique, questions, validations, passes, projets };
  } finally { db.close(); }
}

function lireCommits(depot, ids) {
  if (!depot || !fs.existsSync(depot)) return { absent: 'dépôt git absent', commits: [] };
  let brut;
  try {
    brut = execFileSync('git', ['-C', depot, 'log', '--no-merges', '--date=iso-strict', '--format=%x1e%H%x1f%an%x1f%ad%x1f%s%x1f%b'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch { return { absent: 'historique git illisible', commits: [] }; }
  const commits = [];
  for (const bloc of brut.split('\x1e')) {
    if (!bloc.trim()) continue;
    const [hash, auteur, date, sujet, corps = ''] = bloc.split('\x1f');
    const cites = new Set(((sujet + '\n' + corps).match(ID_TACHE) || []).filter(id => ids.has(id)));
    if (!cites.size) continue;
    commits.push({ hash: hash.slice(0, 10), auteur, date, sujet: String(sujet).trim(), taches: [...cites].sort() });
  }
  commits.reverse();
  return { absent: null, commits };
}

// ---------- construction du bilan ----------
function bilan(options = {}) {
  const projet = String(options.projet || '').trim();
  if (!projet) throw Object.assign(new Error('projet requis (--projet <clé>)'), { code: 2 });
  const base = options.base || BASE_DEFAUT();
  const depot = options.depot === undefined ? ENGINE : options.depot;
  const c = { expurgations: 0, confidentielles: 0 };
  const L = lireBase(base, projet);
  const absentes = [...L.absent];
  const fiche = (L.projets || []).find(p => p.cle === projet) || null;
  const taches = L.taches;
  if (!taches.length && !L.absent.length) absentes.push('aucune tâche enregistrée pour le projet « ' + projet + ' »');
  const ids = new Set(taches.map(t => t.id));
  const G = lireCommits(depot, ids);
  if (G.absent) absentes.push(G.absent);

  const parEtat = {};
  for (const t of taches) parEtat[t.etat] = (parEtat[t.etat] || 0) + 1;
  const ouvertes = taches.filter(t => OUVERTS.has(t.etat));
  const validees = taches.filter(t => t.etat === 'validee');
  const moment = options.moment || (taches.length && !ouvertes.length ? 'fin' : 'cours');
  const partiel = moment === 'cours' || ouvertes.length > 0;
  const dates = taches.map(t => iso(t.cree)).filter(Boolean);
  const fins = taches.map(t => iso(t.fin)).filter(Boolean);
  const debut = dates.length ? new Date(Math.min(...dates)).toISOString() : null;
  const dernier = [...dates, ...fins].length ? new Date(Math.max(...dates, ...fins)).toISOString() : null;

  const refus = L.historique.filter(h => h.action === 'refuser');
  const blocages = L.historique.filter(h => h.action === 'bloquer');
  const baux = L.historique.filter(h => h.action === 'bail-expire' || h.action === 'processus-interrompu');

  const passesFinies = L.passes.filter(p => iso(p.debut) !== null && iso(p.fin) !== null && iso(p.fin) >= iso(p.debut));
  const dureesPasses = passesFinies.filter(p => p.motif === 'finir').map(p => iso(p.fin) - iso(p.debut));
  const dureesTaches = taches.filter(t => iso(t.cree) !== null && iso(t.fin) !== null && iso(t.fin) >= iso(t.cree)).map(t => iso(t.fin) - iso(t.cree));
  const travailParBot = {};
  for (const p of passesFinies) {
    const b = (travailParBot[p.bot] ||= { passes: 0, ms: 0 });
    b.passes++; b.ms += iso(p.fin) - iso(p.debut);
  }

  const proprietaire = { actions: {}, decisions: [], decisionsAutres: [], demandes: 0 };
  const bots = {};
  const programmes = {};
  const bot = nom => (bots[nom] ||= { actions: {}, passes: 0, msPasses: 0, tachesTenues: new Set(), refus: 0, validations: 0, livraisons: 0 });
  for (const h of L.historique) {
    const qui = String(h.qui || '').toLowerCase();
    if (qui === 'proprietaire') { proprietaire.actions[h.action] = (proprietaire.actions[h.action] || 0) + 1; continue; }
    if (PROGRAMMES.has(qui)) { const p = (programmes[qui] ||= {}); p[h.action] = (p[h.action] || 0) + 1; continue; }
    const b = bot(qui);
    b.actions[h.action] = (b.actions[h.action] || 0) + 1;
    if (h.action === 'refuser') b.refus++;
    if (h.action === 'valider') b.validations++;
    if (h.action === 'finir') b.livraisons++;
  }
  for (const t of taches) {
    if (String(t.demandeur || '').toLowerCase() === 'proprietaire') proprietaire.demandes++;
    if (t.pris_par && !PROGRAMMES.has(String(t.pris_par).toLowerCase()) && String(t.pris_par).toLowerCase() !== 'proprietaire') bot(t.pris_par).tachesTenues.add(t.id);
  }
  for (const [nom, w] of Object.entries(travailParBot)) { if (PROGRAMMES.has(nom)) continue; const b = bot(nom); b.passes = w.passes; b.msPasses = w.ms; }
  for (const q of L.questions) {
    if (q.etat !== 'repondue') continue;
    const d = { id: q.id, type: q.type, par: q.qui || 'inconnu', tache: q.tache || null, question: ligneSure(q.texte, c, 160), reponse: ligneSure(q.reponse, c, 200) };
    if (String(q.qui || '').toLowerCase() === 'proprietaire') proprietaire.decisions.push(d); else proprietaire.decisionsAutres.push(d);
  }
  for (const v of L.validations) {
    if (v.etat !== 'fermee') continue;
    proprietaire.decisions.push({ id: v.id, type: 'validation-outil', par: 'proprietaire', tache: v.tache || null, question: ligneSure((v.outil || '') + ' · ' + (v.cible || ''), c, 160), reponse: ligneSure(v.geste || '', c, 80) });
  }
  const decisionsOuvertes = L.questions.filter(q => q.etat !== 'repondue').length + L.validations.filter(v => v.etat !== 'fermee').length;

  const tachesAvecCommit = new Set(G.commits.flatMap(x => x.taches));
  const livrees = taches.filter(t => t.etat === 'validee' || t.etat === 'finie');
  const livreesSansCommit = G.absent ? [] : livrees.filter(t => !t.sans_code && !tachesAvecCommit.has(t.id));

  // ---------- faits ----------
  const faits = [];
  faits.push('Projet « ' + projet + ' »' + (fiche && fiche.nom ? ' (' + ligneSure(fiche.nom, c, 80) + ')' : '') + ' : ' + taches.length + ' tâche(s) enregistrée(s).');
  if (debut) faits.push('Première tâche créée le ' + jourToronto(debut) + ', dernière activité enregistrée le ' + jourToronto(dernier) + ' (heure de Toronto).');
  faits.push('États : ' + (Object.entries(parEtat).sort().map(([e, n]) => e + ' ' + n).join(', ') || 'aucun') + '.');
  faits.push(ouvertes.length ? 'Bilan en cours de projet : ' + ouvertes.length + ' tâche(s) encore ouverte(s) (' + ouvertes.map(t => t.id + ' ' + t.etat).join(', ') + ').' : (taches.length ? 'Aucune tâche ouverte au moment du bilan.' : 'Avancement inconnu : aucune tâche.'));
  faits.push('Refus après revue : ' + refus.length + (refus.length ? ' (' + [...new Set(refus.map(h => h.tache))].join(', ') + ')' : '') + '.');
  faits.push('Blocages déclarés : ' + blocages.length + ' ; baux expirés ou processus interrompus : ' + baux.length + '.');
  if (dureesPasses.length) faits.push('Durée des passes terminées par une livraison : médiane ' + dureeHumaine(mediane(dureesPasses)) + ', total ' + dureeHumaine(dureesPasses.reduce((a, b) => a + b, 0)) + ' sur ' + dureesPasses.length + ' passe(s).');
  else faits.push('Durée des passes : donnée absente (aucune passe terminée par une livraison).');
  if (dureesTaches.length) faits.push('Délai création → fin des tâches : médiane ' + dureeHumaine(mediane(dureesTaches)) + ' sur ' + dureesTaches.length + ' tâche(s).');
  else faits.push('Délai création → fin des tâches : donnée absente.');
  if (G.absent) faits.push('Commits : ' + G.absent + '.');
  else faits.push('Commits citant une tâche du projet : ' + G.commits.length + ', couvrant ' + tachesAvecCommit.size + ' tâche(s).');
  faits.push('Décisions enregistrées (questions répondues, validations d\'outils fermées) : ' + (proprietaire.decisions.length + proprietaire.decisionsAutres.length) + (decisionsOuvertes ? ' ; ' + decisionsOuvertes + ' encore ouverte(s)' : '') + '.');
  for (const a of absentes) faits.push('Donnée absente : ' + a + '.');

  // ---------- recommandations ----------
  const recommandations = [], sources = [];
  const refusParTache = {};
  for (const h of refus) (refusParTache[h.tache] ||= []).push(h);
  for (const [id, rs] of Object.entries(refusParTache)) {
    recommandations.push(id + ' refusée ' + rs.length + ' fois : relire le critère de revue et la consigne donnée à l\'ouvrier avant de relancer.');
    for (const h of rs) sources.push({ type: 'refus', ref: id, par: h.qui, quand: h.quand, extrait: ligneSure(h.note, c, 260) });
  }
  if (baux.length) recommandations.push(baux.length + ' bail/baux expiré(s) ou processus interrompu(s) : vérifier la durée des baux et le renouvellement de prise en charge pour les travaux longs.');
  const bloquesParTache = {};
  for (const h of blocages) (bloquesParTache[h.tache] ||= []).push(h);
  for (const [id, bs] of Object.entries(bloquesParTache)) if (bs.length >= 2) {
    recommandations.push(id + ' bloquée ' + bs.length + ' fois : chercher la cause commune (outil, dépendance, accès).');
    sources.push({ type: 'blocage', ref: id, par: bs[bs.length - 1].qui, quand: bs[bs.length - 1].quand, extrait: ligneSure(bs[bs.length - 1].note, c, 260) });
  }
  if (livreesSansCommit.length) {
    recommandations.push(livreesSansCommit.length + ' tâche(s) livrée(s) sans commit citant leur identifiant : vérifier si le travail est sans code, non commité, ou commité sans référence.');
    for (const t of livreesSansCommit.slice(0, 20)) sources.push({ type: 'livraison sans commit', ref: t.id, par: t.pris_par || '', quand: t.fin || t.maj, extrait: ligneSure(t.titre, c, 160) });
  }
  if (decisionsOuvertes) recommandations.push(decisionsOuvertes + ' décision(s) encore ouverte(s) : à trancher avant un bilan de fin.');
  if (absentes.length) recommandations.push('Preuves manquantes : ' + absentes.join(' ; ') + '. Compléter ces sources avant de tirer des conclusions.');
  if (!recommandations.length) recommandations.push('Aucun signal d\'amélioration tiré des preuves disponibles.');

  // ---------- extrait professionnel pour Orion (aperçu seulement) ----------
  const nomBots = Object.keys(bots).sort();
  const orion = [];
  orion.push('APERÇU LOCAL EXPURGÉ — destiné à Orion, NON TRANSMIS. À faire relire par Proprietaire avant tout usage.');
  orion.push('');
  orion.push('Projet : ' + (fiche && fiche.nom ? ligneSure(fiche.nom, c, 80) + ' (' + projet + ')' : projet));
  orion.push('Période : ' + (debut ? jourToronto(debut) : 'date absente') + ' → ' + (partiel ? 'en cours' : (dernier ? jourToronto(dernier) : 'date absente')));
  orion.push('Statut : ' + (partiel ? 'bilan partiel (projet en cours)' : 'bilan de fin de projet'));
  orion.push('Réalisations validées : ' + validees.length + ' tâche(s) validée(s) sur ' + taches.length + '.');
  for (const t of validees.slice(-8)) orion.push('  - ' + t.id + ' : ' + ligneSure(t.titre, c, 140));
  if (validees.length > 8) orion.push('  - … ' + (validees.length - 8) + ' autre(s) tâche(s) validée(s) listée(s) dans le bilan.');
  const actionsProprietaire = Object.entries(proprietaire.actions).sort().map(([a, n]) => a + ' ' + n).join(', ');
  orion.push('Rôle de Proprietaire (d\'après les preuves) : ' + proprietaire.demandes + ' demande(s) de sa part, ' + proprietaire.decisions.length + ' décision(s) enregistrée(s)' + (actionsProprietaire ? ', actions : ' + actionsProprietaire : '') + '.');
  orion.push('Équipe de bots : ' + (nomBots.length ? nomBots.join(', ') : 'aucune contribution de bot enregistrée') + '.');
  if (G.absent) orion.push('Commits : donnée absente.'); else orion.push('Commits liés aux tâches du projet : ' + G.commits.length + '.');
  orion.push('Rien d\'inventé : chaque ligne vient des tâches, décisions, commits, refus et durées locales ; les données absentes sont signalées dans le bilan.');

  const contributions = {
    proprietaire: { demandes: proprietaire.demandes, actions: proprietaire.actions, decisions: proprietaire.decisions },
    decisionsParAutres: proprietaire.decisionsAutres,
    bots: Object.fromEntries(nomBots.map(n => { const b = bots[n]; return [n, { actions: b.actions, tachesTenues: b.tachesTenues.size, livraisons: b.livraisons, validations: b.validations, refus: b.refus, passes: b.passes, tempsPasses: b.passes ? dureeHumaine(b.msPasses) : 'durée absente' }]; })),
    programmes,
  };

  const resultat = {
    format: 1,
    projet,
    moment,
    partiel,
    genere: new Date().toISOString(),
    faits,
    contributions,
    recommandations,
    sourcesAExaminer: sources,
    preuves: {
      taches: taches.map(t => ({ id: t.id, titre: ligneSure(t.titre, c, 160), etat: t.etat, demandeur: t.demandeur, pris_par: t.pris_par || null, cree: t.cree, fin: t.fin || null })),
      refus: refus.map(h => ({ tache: h.tache, par: h.qui, quand: h.quand, note: ligneSure(h.note, c, 260) })),
      commits: G.commits.map(x => ({ hash: x.hash, date: x.date, taches: x.taches, sujet: ligneSure(x.sujet, c, 160) })),
      livreesSansCommit: livreesSansCommit.map(t => t.id),
    },
    donneesAbsentes: absentes,
    orion: orion.join('\n'),
    confidentialite: { expurgations: c.expurgations, lignesConfidentiellesRetirees: c.confidentielles, transmis: false, publie: false, canonModifie: false },
    limites: ['Les commits sont attribués à un projet par les identifiants de tâches cités dans leur message.', 'Les questions sans tâche liée ne sont rattachées à aucun projet.', 'L\'auteur git est commun au studio : les commits ne sont pas attribués nominativement à un bot.'],
  };
  const { genere, ...stable } = resultat;
  resultat.empreinte = sha(JSON.stringify(stable)).slice(0, 16);
  return resultat;
}

function markdown(b) {
  const l = [];
  l.push('# Rétrospective — ' + b.projet + (b.partiel ? ' (bilan partiel)' : ' (fin de projet)'));
  l.push('');
  l.push('Aperçu local expurgé. Aucune transmission à Orion, aucune publication, canon inchangé. Empreinte des preuves : ' + b.empreinte + '.');
  l.push('');
  l.push('## Faits');
  for (const f of b.faits) l.push('- ' + f);
  l.push('');
  l.push('## Contributions de Proprietaire');
  l.push('- Demandes faites par Proprietaire : ' + b.contributions.proprietaire.demandes);
  const as = Object.entries(b.contributions.proprietaire.actions).sort();
  l.push('- Actions de Proprietaire : ' + (as.length ? as.map(([a, n]) => a + ' ' + n).join(', ') : 'aucune enregistrée'));
  for (const d of b.contributions.proprietaire.decisions) l.push('- Décision ' + d.id + ' (' + d.type + (d.tache ? ', ' + d.tache : '') + ') : ' + d.question + ' → ' + d.reponse);
  if (!b.contributions.proprietaire.decisions.length) l.push('- Décisions de Proprietaire : aucune enregistrée pour ce projet.');
  for (const d of b.contributions.decisionsParAutres) l.push('- Décision ' + d.id + ' par ' + d.par + ' : ' + d.question + ' → ' + d.reponse);
  l.push('');
  l.push('## Contributions des bots');
  const noms = Object.keys(b.contributions.bots);
  if (!noms.length) l.push('- Aucune contribution de bot enregistrée.');
  for (const n of noms) {
    const x = b.contributions.bots[n];
    l.push('- ' + n + ' : ' + x.tachesTenues + ' tâche(s) tenue(s), ' + x.livraisons + ' livraison(s), ' + x.validations + ' validation(s), ' + x.refus + ' refus, ' + x.passes + ' passe(s), temps de passe ' + x.tempsPasses);
  }
  const pr = Object.keys(b.contributions.programmes);
  if (pr.length) l.push('- Programmes (ni Proprietaire ni bot) : ' + pr.map(p => p + ' (' + Object.entries(b.contributions.programmes[p]).sort().map(([a, n]) => a + ' ' + n).join(', ') + ')').join(' ; '));
  l.push('');
  l.push('## Recommandations d\'amélioration des outils');
  for (const r of b.recommandations) l.push('- ' + r);
  l.push('');
  l.push('## Sources à examiner');
  if (!b.sourcesAExaminer.length) l.push('- Aucune source signalée.');
  for (const s of b.sourcesAExaminer) l.push('- [' + s.type + '] ' + s.ref + (s.par ? ' (' + s.par + ')' : '') + ' : ' + s.extrait);
  l.push('');
  l.push('## Extrait professionnel destiné à Orion');
  l.push('');
  for (const x of b.orion.split('\n')) l.push('> ' + x);
  l.push('');
  l.push('## Confidentialité et limites');
  l.push('- Expurgations : ' + b.confidentialite.expurgations + ' ; lignes confidentielles retirées : ' + b.confidentialite.lignesConfidentiellesRetirees + '.');
  for (const x of b.limites) l.push('- ' + x);
  l.push('');
  return l.join('\n');
}

// Écrit l'aperçu dans <sortie>/<projet>/ : mêmes fichiers à chaque rejeu, donc aucun doublon.
function ecrire(b, sortie) {
  const dossier = path.join(sortie || SORTIE_DEFAUT(), b.projet.replace(/[^a-z0-9._-]/gi, '_'));
  fs.mkdirSync(dossier, { recursive: true });
  const fichiers = { 'bilan.md': markdown(b), 'orion.md': b.orion + '\n', 'bilan.json': JSON.stringify(b, null, 2) + '\n' };
  const sansDate = s => s === null ? null : s.replace(/"genere": "[^"]*"/, '').replace(/Généré le [^\n]*/, '');
  const existait = fs.existsSync(path.join(dossier, 'bilan.json'));
  let identique = existait;
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const f = path.join(dossier, nom);
    const avant = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    if (sansDate(avant) !== sansDate(contenu)) identique = false;
  }
  if (!identique) for (const [nom, contenu] of Object.entries(fichiers)) fs.writeFileSync(path.join(dossier, nom), contenu);
  return { dossier, fichiers: Object.keys(fichiers).map(n => path.join(dossier, n)), etat: !existait ? 'créé' : identique ? 'inchangé (rejeu sans doublon)' : 'mis à jour (preuves changées)' };
}

function projetsConnus(base) {
  const b = base || BASE_DEFAUT();
  if (!fs.existsSync(b)) return [];
  const db = new DatabaseSync(b, { readOnly: true });
  try { return tableExiste(db, 'projects') ? db.prepare('select cle, nom from projects order by cle').all() : []; }
  finally { db.close(); }
}

function cli(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--projet') args.projet = argv[++i];
    else if (a === '--moment') args.moment = argv[++i];
    else if (a === '--sortie') args.sortie = argv[++i];
    else if (a === '--base') args.base = argv[++i];
    else if (a === '--depot') args.depot = argv[++i];
    else if (a === '--json') args.json = true;
    else if (a === '--projets') args.projets = true;
    else if (a === '--aide' || a === '-h') args.aide = true;
    else { console.error('option inconnue : ' + a); return 2; }
  }
  if (args.aide) { console.log('node Tools/Workshop/Core/retrospective.js --projet <clé> [--moment cours|fin] [--sortie <dossier>] [--json]\nnode Tools/Workshop/Core/retrospective.js --projets'); return 0; }
  if (args.projets) { for (const p of projetsConnus(args.base)) console.log(p.cle + '\t' + (p.nom || '')); return 0; }
  if (!args.projet) { console.error('projet requis (--projet <clé>)'); return 2; }
  if (args.moment && !['cours', 'fin'].includes(args.moment)) { console.error('--moment cours|fin'); return 2; }
  const b = bilan(args);
  const e = ecrire(b, args.sortie);
  if (args.json) console.log(JSON.stringify(b, null, 2));
  else console.log(markdown(b));
  console.error('Aperçu ' + e.etat + ' : ' + e.dossier);
  return 0;
}

module.exports = { bilan, markdown, ecrire, expurger, ligneSure, projetsConnus, SORTIE_DEFAUT };
if (require.main === module) {
  try { process.exitCode = cli(process.argv.slice(2)); }
  catch (e) { console.error(e.message); process.exitCode = e.code === 2 ? 2 : 1; }
}
