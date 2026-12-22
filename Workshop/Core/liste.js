// Liste de tâches (côté code) : lecture et écriture des tâches, questions, wishlist et paliers, partagées par l'Accueil, bot.js et l'importeur (les bots écrivent sans serveur).
// Dans le dossier des données du Workshop : journal.txt ; la vision est dans classeur.db (réglage projet.vision). Rien ne s'efface.
// Tâches, prises, questions des bots, feux verts : la base unique noyau/taches.js (taches.db) fait foi, seule. Les anciennes copies
// de compatibilité (tâches, prises, questions, réponses, autorisations en JSON) ont été retirées au ménage du 22 nov. 2026 :
// plus rien n'est lu ni écrit à côté. Base en panne ou transition refusée = erreur claire, rien écrit.
'use strict';
const FUSEAU = process.env.WORKSHOP_TIMEZONE || require('./chemins.js').reglage('fuseau', undefined) || undefined; // fuseau de la machine, ou WORKSHOP_TIMEZONE (nom IANA)
const fs = require('fs');
const path = require('path');
const http = require('http');
const N = require('./noyau.js');
const K = require('./cle-wishlist.js'); // id propre : P1.2a, W-123, CAM-32, CAPY-18 (même formule que l'Accueil)

const ET = require('./etats.js'), TB = ET.TACHE_COMMANDE; // vue de bot.js des états de la base (en-cours, bloque, fini)
const ETATS = TB.codes;
const f = nom => path.join(N.dossierDonnees(), nom);
const auj = () => new Date().toISOString();
const txt = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 300);

function lire(nom, defaut) { try { return N.lireJson(f(nom)); } catch (e) { return defaut; } }
function ecrire(nom, o) { N.assurerEspace(); N.ecrireJson(f(nom), o); }

// ---------- Tâches des bots (taches.db) ----------
// base(fn) : appelle fn(T) sur la base unique ; une panne devient une erreur claire « taches.db ... » (statut gardé : 400, 404, 409).
function base(fn) {
  let T;
  try { T = require('./taches.js'); }
  catch (e) { throw Object.assign(new Error('taches.db injoignable (' + e.message + ') : rien écrit'), { statut: 503 }); }
  try { return fn(T); }
  catch (e) { throw Object.assign(new Error('taches.db : ' + e.message + (e.statut && e.statut < 500 ? '' : ' (rien écrit)')), { statut: e.statut || 503 }); }
}
const ETAT_JSON = TB.depuisTache; // recue, en-cours -> en-cours ; bloquee -> bloque ; finie -> fini ; validee, jetee... gardent leur nom
function versJson(t) { // tâche de la base -> forme rendue (bot.js, Workshop ; même forme qu'avant)
  return { id: t.id, bot: t.pris_par || t.demandeur, titre: t.titre, etat: ETAT_JSON[t.etat] || t.etat, debut: t.cree, fin: t.fin || null, note: t.note || '', maj: t.maj, projet: t.projet, etat_base: t.etat };
}
// Lecture : la base. Ordre : du plus ancien au plus récent (les lecteurs font slice(-60).reverse()).
function taches() { return base(T => T.tachesBots().map(versJson)); }
function nouvelleTache(bot, titre, note, projet) {
  bot = txt(bot, 40) || 'bot'; titre = String(titre === undefined || titre === null ? '' : titre).trim(); // entier : la base garde tout (titre court + details)
  if (!titre) throw Object.assign(new Error('titre requis'), { statut: 400 });
  const id = 'T' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const b = base(T => { T.ajouter({ id, projet: projet || 'grok-engine', titre, demandeur: bot, destinataire: bot, source: ET.SOURCE_COMMANDE }); return T.changer(id, 'prendre', bot, note || '', { attribuer: true }); }); // adresse traduite du nom du bot (T-000760) : il la reçoit
  const t = Object.assign(versJson(b), { bot, fin: null });
  N.journal(bot, 'tache-debut', t.titre);
  return t;
}
// etat : en-cours (reprend) | bloque | fini (codes stricts : écriture). Le bot qui écrit est celui qui tient la tâche (pris_par dans la base).
// Un mot en français (« terminé ») : `node noyau/etats.js etat "terminé" --entite commande` donne le code.
function majTache(id, etat, note) {
  if (!TB.connu(etat)) throw Object.assign(new Error('état inconnu (' + TB.codes.join(', ') + ')'), { statut: 400 });
  const action = TB.action[etat];
  const b = base(T => {
    const t0 = T.voir(id).tache;
    if (etat === TB.EN_COURS && t0.etat === ET.TACHE.EN_COURS) return note ? T.noter(t0.id, t0.pris_par || t0.demandeur, note) && T.voir(t0.id).tache : t0; // déjà en cours : rien à changer
    return T.changer(t0.id, action, t0.pris_par || t0.demandeur, note === undefined ? '' : note);
  });
  const t = Object.assign(versJson(b), { etat, fin: etat === 'fini' ? (b.fin || auj()) : null, maj: auj() });
  if (note !== undefined) t.note = String(note === null ? '' : note).replace(/\s+/g, ' ').trim(); // entière, comme dans la base
  N.journal(t.bot, 'tache-' + etat, t.titre + (t.note ? ' : ' + t.note : ''));
  return t;
}
function message(bot, texte, niveau) {
  bot = txt(bot, 40) || 'bot'; texte = txt(texte, 500);
  if (!texte) throw Object.assign(new Error('texte requis'), { statut: 400 });
  niveau = ['info', 'alerte'].includes(niveau) ? niveau : 'info';
  N.journal(bot, niveau === 'alerte' ? 'alerte' : 'message', texte);
  return { ok: true };
}

// ---------- Vision ----------
// Vision du projet : classeur.db, réglage projet.vision (noyau/ressources.js) ; vision.json repris une fois, plus jamais lu.
const RS = () => require('./ressources.js');
function vision() { return Object.assign({ titre: '', resume: '', theme: '', jam_fin: '' }, RS().reglage('projet.vision', {}) || {}); }
function ecrireVision(c) {
  const v = { titre: txt(c.titre, 120), resume: txt(c.resume, 1200), theme: txt(c.theme, 200), jam_fin: /^\d{4}-\d{2}-\d{2}/.test(c.jam_fin || '') ? String(c.jam_fin).slice(0, 10) : '' };
  RS().regler('projet.vision', v, 'steve'); N.journal('atelier', 'vision', v.titre || '(sans titre)');
  return v;
}

// ---------- Journal (devlog) ----------
function journal(n) {
  let t = ''; try { t = fs.readFileSync(f('journal.txt'), 'utf8'); } catch (e) { return []; }
  const lignes = t.split('\n').filter(Boolean).slice(-(n || 80));
  return lignes.map(l => { const [ts, outil, action, ...r] = l.split('\t'); return { ts, outil, action, detail: r.join(' ') }; }).reverse();
}

// ---------- Catalogue (comptes, mis en cache 8 s) ----------
let cache = { t: 0, v: null };
function catalogue() {
  if (cache.v && Date.now() - cache.t < 8000) return cache.v;
  const l = N.listerArticles({});
  const parStatut = {}, parRayon = {};
  for (const a of l) { parStatut[a.statut || 'a-valider'] = (parStatut[a.statut || 'a-valider'] || 0) + 1; parRayon[a.rayon] = (parRayon[a.rayon] || 0) + 1; }
  cache = { t: Date.now(), v: { total: l.length, parStatut, parRayon } };
  return cache.v;
}

// ---------- Outils en ligne (ping local, 400 ms) ----------
// Perfect Motion n'a plus de port : c'est un module du serveur du Workshop (/m/perfectmotion/, ARCHITECTURE.md étape 3).
const OUTILS = [['Catalogue', 47831], ['SoulForge', 47841], ['Crazy Threads', 47842], ['Voice Forge', 47844], ['Jukebox', 47845]];
function ping(port) {
  return new Promise(ok => {
    const r = http.get({ host: '127.0.0.1', port, path: '/api/ping', timeout: 400 }, res => { res.resume(); ok(res.statusCode === 200); });
    r.on('timeout', () => { r.destroy(); ok(false); }); r.on('error', () => ok(false));
  });
}
async function outils() { return Promise.all(OUTILS.map(async ([nom, port]) => ({ nom, port, en_ligne: await ping(port) }))); }

// ---------- Chemins (depuis __dirname = Grok_Engine\Workshop\Core) ----------
// ..\..\.. = Grok_Engine  ->  Grok_Engine\Outils\Workshop\donnees
// Jalons (étapes du jeu) : le fichier de la colonne jalons de la table projects (noyau/projets.js, T-000759) ; aucun projet en dur ici.
// Un seul projet a des jalons aujourd'hui : le premier qui en a. GROK_PALIERS = dossier d'un paliers.json d'essai (tests seulement).
function jalons() {
  let p = null; try { p = require('./projets.js').avecJalons()[0] || null; } catch (e) { p = null; }
  if (process.env.GROK_PALIERS) return { fichier: path.join(path.resolve(process.env.GROK_PALIERS), 'paliers.json'), projet: p ? p.cle : '' };
  return { fichier: p ? p.fichier_jalons : '', projet: p ? p.cle : '' };
}
const lireBrut = p => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
const motif = e => e.code === 'ENOENT' ? 'fichier absent' : e.message;

// ---------- Jalons du projet (format : FORMAT-DONNEES.md) ; lecture seule ----------
function paliers() {
  const fichier = jalons().fichier;
  try {
    if (!fichier) throw new Error('aucun projet n\'a de jalons (table projects)');
    const o = lireBrut(fichier);
    if (!o || typeof o !== 'object') throw new Error('contenu inattendu');
    // noms_provisoires est ignoré (présent ou non)
    return { ok: true, projet: o.projet || '', depot: o.depot || '', mis_a_jour: o.mis_a_jour || '',
      regles: Array.isArray(o.regles_absolues) ? o.regles_absolues : [], paliers: Array.isArray(o.paliers) ? o.paliers : [] };
  } catch (e) { return { ok: false, erreur: motif(e) + ' (' + fichier + ')', paliers: [], regles: [] }; }
}

// ---------- Autorisations (feux verts de Steve, taches.db) ; le responsable des paliers et les bots des tâches lisent ----------
// Feu vert de Steve : la base fait foi (v5). Chaque palier a un reçu unique « palier:U2 » ; une relance ne crée rien en double.
// Les tâches connues du palier reçoivent la note. S'il n'en a aucune dans la base (paliers futurs encore vides), le responsable des paliers reçoit
// une tâche de suivi du feu vert (il tient les paliers et change leur statut ; Steve ne modifie jamais paliers.json ici).
// Responsable des paliers : un rôle ou un palier (jamais un nom de bot). Config (clé « responsablePaliers ») ; défaut : le rôle « charge ».
const RESPONSABLE_PALIERS = require('./chemins.js').reglage('responsablePaliers', 'charge');
function inscrireAutorisation(T, e, p) {
  const sujet = 'palier:' + e.palier, ancien = T.feuxVerts({ prefixe: sujet }).find(f => f.sujet === sujet);
  if (ancien) return ancien;
  const L = [], ids = new Set();
  for (const x of (p && Array.isArray(p.taches) ? p.taches : [])) {
    if (!x || !x.id) continue;
    try { const t = T.voir(x.id).tache; if (!ids.has(t.id)) { ids.add(t.id); L.push(t); } } catch (err) { if (err.statut !== 404) throw err; }
  }
  const texte = 'Feu vert de Steve : palier ' + e.palier + (p && p.nom ? ' — ' + p.nom : '') + ' autorisé';
  return T.enLot(() => {
    const commun = { texte, projet: jalons().projet, par: e.par || 'Steve (Workshop)', quand: e.le, ancien: !!e.ancien };
    const f = T.feuVert(Object.assign({}, commun, { sujet, tache: L[0] && L[0].id, pour: L[0] ? undefined : RESPONSABLE_PALIERS, // tâche connue : son bot (taches.js feuVert)
      details: 'Steve a autorisé ce palier dans le Workshop. Mettre le statut du palier à jour, puis coordonner ses tâches. paliers.json n\'a pas été modifié par ce clic.' }));
    for (const t of L.slice(1)) T.feuVert(Object.assign({}, commun, { sujet: sujet + '/' + t.id, tache: t.id }));
    return f;
  });
}
function autorisations() {
  try {
    const L = base(T => T.feuxVerts({ prefixe: 'palier:' })).filter(f => !f.sujet.includes('/')).map(f => ({ palier: f.sujet.slice(7), le: f.quand, par: f.par, tache: f.tache, bot: f.bot, id: f.id }));
    return { ok: true, erreur: '', autorisations: L };
  } catch (e) { return { ok: false, erreur: e.message, autorisations: [] }; }
}
function isomachine(d) { // ISO 8601 avec le décalage réel de la machine
  const p = {};
  new Intl.DateTimeFormat('sv-SE', { timeZone: FUSEAU, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  const loc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const min = Math.round((loc - Math.floor(d.getTime() / 1000) * 1000) / 60000), a = Math.abs(min);
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second +
    (min < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
}
// « Autoriser » : la base (feu vert + note sur la tâche du bot). paliers.json inchangé.
function autoriserPalier(id) {
  id = txt(id, 20);
  let o; try { o = lireBrut(jalons().fichier); } catch (e) { throw Object.assign(new Error('fichier des jalons illisible : ' + motif(e)), { statut: 500 }); }
  const p = (Array.isArray(o.paliers) ? o.paliers : []).find(x => x.id === id);
  if (!p) throw Object.assign(new Error('palier introuvable'), { statut: 404 });
  if (p.statut !== 'rouge') throw Object.assign(new Error('palier déjà en cours ou validé (' + p.statut + ')'), { statut: 409 });
  const entree = { palier: id, le: isomachine(new Date()), par: 'Steve (Workshop)' };
  const f = base(T => {
    if (T.feuxVerts({ prefixe: 'palier:' }).some(f => f.sujet === 'palier:' + id)) throw err('palier ' + id + ' déjà autorisé', 409);
    return inscrireAutorisation(T, entree, p);
  });
  N.journal('atelier', 'palier', id + ' autorisé (' + f.id + ', tâche ' + f.tache + ', ' + f.bot + ')');
  return { ok: true, id, entree: Object.assign({}, entree, { tache: f.tache, bot: f.bot }), base: f };
}

const err = (m, statut) => Object.assign(new Error(m), { statut });
const txtL = (v, max) => String(v === undefined || v === null ? '' : v).replace(/\r/g, '').trim().slice(0, max); // garde les retours à la ligne

// ---------- À répondre : questions des bots, réponses de Steve (taches.db, table questions, type « bot ») ----------
// La base seule (noyau/taches.js, ids Q-nnnn). Forme rendue inchangée : { ok, erreur, questions, reponses }.
const parQui = q => q === 'atelier' ? 'Steve (Workshop)' : 'Steve';
function vueQ(q) {
  const v = { id: q.id, question: q.texte, de: q.de || q.bot || 'bot', le: q.quand, contexte: q.contexte || '', options: q.choix.map(c => c.libelle) };
  if (q.tache) v.tache = q.tache;
  if (q.ancien) v.ancien = q.ancien;
  return v;
}
function aRepondre() {
  const r = { ok: true, erreur: '', questions: [], reponses: [] }, pb = m => { r.ok = false; r.erreur += (r.erreur ? ' · ' : '') + m; };
  try {
    const L = base(T => T.questions()).filter(q => q.type === 'bot');
    r.questions = L.map(vueQ);
    r.reponses = L.filter(q => q.etat === 'repondue').map(q => ({ id: q.id, reponse: q.reponse, le: q.repondue, par: parQui(q.qui) }));
  } catch (e) { pb(e.message); }
  return r;
}
// c : { de, question, contexte?, options?, tache? } -> la question (même forme qu'avant, id Q-nnnn de la base)
function nouvelleQuestion(c) {
  c = c || {};
  const de = txt(c.de, 40) || 'bot', question = txt(c.question, 1000), contexte = txtL(c.contexte, 3000);
  if (!question) throw err('question requise', 400);
  const options = (Array.isArray(c.options) ? c.options : []).map(o => txt(o, 200)).filter(Boolean).slice(0, 10);
  const q = vueQ(base(T => T.questionBot({ de, question, contexte, options, tache: c.tache ? txt(c.tache, 40) : undefined })));
  N.journal(de, 'question', q.id + (q.tache ? ' [' + q.tache + ']' : '') + ' : ' + question.slice(0, 120));
  return q;
}
// Réponse de Steve depuis le Workshop : la base (notée sur la tâche liée).
function repondre(id, reponse) {
  id = txt(id, 40); reponse = txtL(reponse, 2000);
  if (!id || !reponse) throw err('id et réponse requis', 400);
  const r = base(T => T.repondre(id, reponse, 'steve'));
  const entree = { id: r.id, reponse: r.reponse, le: isomachine(new Date()), par: 'Steve (Workshop)' };
  N.journal('atelier', 'reponse', r.id + (r.tache ? ' [' + r.tache + ']' : '') + ' : ' + reponse.replace(/\s+/g, ' ').slice(0, 120));
  return { ok: true, id: r.id, tache: r.tache || null, entree };
}

// ---------- Wishlist du jeu actif (WISHLIST.md en lecture seule, relue au plus toutes les 10 s) ----------
let cacheW = { t: 0, v: null };
const memeBot = (a, b) => { a = String(a || '').trim().toLowerCase(); b = String(b || '').trim().toLowerCase(); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
// Prises : les tâches en cours à un bot, dans la base (même forme qu'avant : { id, bot, le }).
function lirePrises() {
  try { return { liste: base(T => T.liste({ etat: ET.TACHE.EN_COURS })).filter(t => t.pris_par).map(t => ({ id: t.id, bot: t.pris_par, le: t.maj || '' })), erreur: '' }; }
  catch (e) { return { liste: [], erreur: e.message }; }
}
// La base (taches.db) donne le texte, l'ordre et le statut ; le BOT est relu à chaque appel
// (noyau/statut-bots.js ligneDepuisBase : clé de souhait ou id). Une ligne sans tâche dans la base n'est jamais « en cours » et n'a pas de bot.
// Le responsable des jalons n'est plus donné (il contredisait la base) ; commit et statut du jalon restent (progression du projet).
function wishlist() {
  if (!cacheW.v || Date.now() - cacheW.t >= 10000) cacheW = { t: Date.now(), v: lireWishlist() };
  const b = cacheW.v; if (!b.ok) return b;
  const P = lirePrises(), ids = new Set(b.sections.flatMap(s => s.items.map(i => i.id)).filter(Boolean));
  P.liste = P.liste.filter(x => ids.has(x.id)); // une prise vise un souhait de la base (les autres tâches en cours n'y sont pas)
  let idx = null, erreurBase = '';
  try { idx = base(() => SB().souhaits()); } catch (e) { erreurBase = e.message; }
  const sections = b.sections.map(s => {
    const items = s.items.map(i => {
      const d = SB().ligneDepuisBase(i, idx), o = { ...i, statut: d.statut, fait: d.statut === SB().LIGNE.x, bot: d.bot, tache: d.tache, etat_base: d.etat };
      delete o.responsable; delete o.prise;
      const pr = d.bot && P.liste.find(x => x.id === d.tache);
      if (pr) o.prise = { bot: pr.bot, le: pr.le || '' };
      return o;
    });
    return { ...s, items, cours: items.filter(i => i.statut === SB().LIGNE['~']).length, fait: items.filter(i => i.fait).length, total: items.length };
  });
  return { ...b, sections, fait: sections.reduce((a, s) => a + s.fait, 0), cours: sections.reduce((a, s) => a + s.cours, 0), prises: P.liste, erreur_prises: P.erreur || erreurBase };
}
const SB = () => require('./statut-bots.js');
// Tâches de paliers.json, annotées depuis la base : bot_base (seulement si la tâche liée est en cours ou bloquée) et etat_base.
// Le fichier n'est pas modifié ; le statut du jalon (progression du projet) reste tel quel.
function paliersVue() {
  const P = paliers(); if (P.ok === false) return P;
  let idx = null; try { idx = base(() => SB().souhaits()); } catch (e) { idx = null; }
  return { ...P, paliers: P.paliers.map(p => !p || !Array.isArray(p.taches) ? p : { ...p, taches: p.taches.map(t => {
    if (!t || typeof t !== 'object') return t;
    const d = SB().ligneDepuisBase({ id: t.id, texte: t.id || '' }, idx);
    return { ...t, bot_base: d.bot, etat_base: d.etat, tache_base: d.tache };
  }) }) };
}
// Carte « Tâches des bots » : TOUTES les tâches actives de la base (reçues, en cours, bloquées), puis les 40 dernières finies ;
// les terminées (finies, validées, jetées) sont résumées par un compte (tachesResume).
function tachesCarte() {
  return base(T => {
    const TA = ET.TACHE, tout = T.liste({ etat: 'tout' }), actives = TA.OUVERTS.filter(x => x !== TA.ENVOYEE);
    const A = tout.filter(t => actives.includes(t.etat)).sort((a, b) => String(b.maj || '').localeCompare(String(a.maj || '')));
    const F = tout.filter(t => t.etat === TA.FINIE).sort((a, b) => String(b.fin || b.maj || '').localeCompare(String(a.fin || a.maj || ''))).slice(0, 40);
    const n = e => tout.filter(t => t.etat === e).length;
    return { liste: A.concat(F).map(versJson), resume: { actives: A.length, finies: n(TA.FINIE), validees: n(TA.VALIDEE), jetees: n(TA.JETEE) } };
  });
}
function tachesPaliers() { // id -> tâche du champ « taches » de paliers.json (lecture seule)
  const m = new Map();
  try { for (const p of (lireBrut(jalons().fichier).paliers || [])) for (const t of (p.taches || [])) if (t && t.id && !m.has(t.id)) m.set(t.id, { ...t, palier: p.id }); } catch (e) { /* palier illisible : pas de responsable */ }
  return m;
}
function lireWishlist() {
  // 23 nov. 2026 (Steve) : plus de WISHLIST.md ; la base taches.db est la seule liste.
  try {
    return base(T => {
      const COL = ET.COLONNE_ACCUEIL.depuisTache;
      const parSection = new Map();
      for (const t of T.tableau()) {
        if (!t.doc) continue;
        const c = COL[t.etat]; if (!c) continue;
        const plein = String(t.ligne || t.titre || '').replace(/\s*\|\s*Etat\s*:?.*$/i, '').trim();
        const statut = c === 'afaire' ? 'afaire' : c === 'encours' ? 'cours' : 'fait';
        const item = { id: K.idPropre(plein) || t.id, fait: statut === 'fait', statut, texte: plein.slice(0, 800), section: t.section || 'Général' };
        const titre = t.section || 'Général';
        if (!parSection.has(titre)) parSection.set(titre, { titre, groupe: '', items: [] });
        parSection.get(titre).items.push(item);
      }
      const sec = [...parSection.values()].map(s => ({ ...s, fait: s.items.filter(i => i.fait).length, total: s.items.length }));
      return { ok: true, sections: sec, fait: sec.reduce((a, s) => a + s.fait, 0), total: sec.reduce((a, s) => a + s.total, 0) };
    });
  } catch (e) { return { ok: false, erreur: 'taches.db : ' + motif(e), sections: [] }; }
}
// t : markdown ; TP : id -> tâche de paliers.json (facultatif). Le texte gardé est la ligne entière : cleV1 la hache telle quelle.
function parserWishlist(t, TP) {
  TP = TP || new Map();
  const sections = []; let cur = null, groupe = '', derniere = null;
  for (const l of String(t || '').split(/\r?\n/)) {
    let m;
    if ((m = /^##\s+(.*)/.exec(l)) && !l.startsWith('###')) { groupe = m[1].trim(); cur = null; derniere = null; }
    else if ((m = /^###\s+(.*)/.exec(l))) { cur = { titre: m[1].trim(), groupe, items: [] }; sections.push(cur); derniere = null; }
    else if ((m = /^-\s*\[([ xX~])\]\s*(.*)/.exec(l))) { // tâche : colonne 0 seulement
      if (!cur) { cur = { titre: groupe || 'Général', groupe, items: [] }; sections.push(cur); }
      let plein = m[2].trim(), etat = '';
      const e = /\s*\|\s*Etat\s*:?\s*(.*)$/i.exec(plein); if (e) { etat = e[1].trim().slice(0, 600); plein = plein.slice(0, e.index).trim(); }
      const id = K.idPropre(plein); // P1.2a, W-123, CAM-32, CAPY-18 ; '' si aucun id en tête
      const statut = m[1] === '~' ? 'cours' : m[1] === ' ' ? 'afaire' : 'fait';
      derniere = { id, fait: statut === 'fait', statut, texte: plein.slice(0, 800), section: cur.titre };
      if (etat) derniere.etat = etat;
      const tp = id && TP.get(id);
      if (tp) {
        if (tp.responsable) derniere.responsable = String(tp.responsable);
        if (tp.commit) derniere.commit = String(tp.commit);
        if (tp.statut) derniere.statut_palier = String(tp.statut);
        if (tp.note) derniere.note_palier = String(tp.note).slice(0, 400);
        derniere.palier = tp.palier;
        if (statut === 'cours' && tp.responsable) derniere.bot = String(tp.responsable);
      }
      cur.items.push(derniere);
    } else if (/^\s+\S/.test(l) && derniere) { // ligne indentée = sous-note, jamais comptée comme tâche
      const n = l.trim().replace(/^[-*]\s*(\[[ xX~]\]\s*)?/, '').slice(0, 400);
      const en = /^Etat\s*:?\s*(.*)/i.exec(n); if (en && !derniere.etat) derniere.etat = en[1].slice(0, 600);
      (derniere.notes = derniere.notes || []).push(n);
    }
  }
  const sec = sections.filter(s => s.items.length).map(s => ({ ...s, fait: s.items.filter(i => i.fait).length, total: s.items.length }));
  return { ok: true, sections: sec, fait: sec.reduce((a, s) => a + s.fait, 0), total: sec.reduce((a, s) => a + s.total, 0) };
}
// Une tâche en cours ne peut pas être prise par un autre bot. Les statuts officiels restent au responsable des paliers.
// Prendre / libérer un souhait : la base seule (en-cours / retour à faire, règles du noyau : un bot ne prend que SES tâches,
// le chargé du projet assigne). Plus de copie WISHLIST.md.
function prendre(id, bot) {
  id = txt(id, 40); bot = txt(bot, 40); // 40 : un id propre (CAM-32, CAPY-18) peut dépasser 20, comme la validation
  if (!id || !bot) throw err('id et bot requis', 400);
  let deja = false;
  const t = base(T => {
    const t0 = T.voir(id).tache;
    if (ET.TACHE.FAITS.includes(t0.etat)) throw err('tâche ' + id + ' déjà faite', 409);
    if (t0.etat === ET.TACHE.EN_COURS && t0.pris_par && t0.pris_par !== bot.toLowerCase()) throw err('tâche ' + id + ' déjà prise par ' + t0.pris_par, 409);
    if (t0.etat === ET.TACHE.EN_COURS && t0.pris_par === bot.toLowerCase()) { deja = true; return t0; } // déjà à lui, en cours
    return T.changer(t0.id, 'prendre', bot, '', { attribuer: true }); // seulement si son adresse (rôle ou palier) le permet
  });
  const entree = { id, bot, le: deja ? (t.maj || '') : isomachine(new Date()) };
  if (deja) return { ok: true, id, entree, deja: true, etat: t.etat };
  N.journal(bot, 'prise', id + ' prise');
  return { ok: true, id, entree, etat: t.etat };
}
function liberer(id, bot) {
  id = txt(id, 40); bot = txt(bot, 40);
  if (!id || !bot) throw err('id et bot requis', 400);
  const t = base(T => {
    const t0 = T.voir(id).tache;
    if (!ET.TACHE.depuis('liberer').includes(t0.etat)) throw err('aucune prise pour ' + id + ' (« ' + t0.etat + ' » dans taches.db)', 404);
    return T.changer(t0.id, 'liberer', bot);
  });
  N.journal(bot, 'liberee', id + ' libérée');
  return { ok: true, id, etat: t.etat };
}

async function etat() {
  let l = [], erreurTaches = '', statutsBots = {}, tachesResume = null;
  try { const c = tachesCarte(); l = c.liste; tachesResume = c.resume; } catch (e) { erreurTaches = e.message; } // la page s'affiche quand même, avec l'erreur
  // Post-its des bots : même calcul que les faces de l'Accueil (noyau/statut-bots.js, taches.db seulement).
  try { statutsBots = require('./statut-bots.js').statuts(); } catch (e) { erreurTaches = erreurTaches || e.message; }
  return { erreur_taches: erreurTaches, statutsBots, tachesResume,
    paliers: paliersVue(), autorisations: autorisations(), wishlist: wishlist(), aRepondre: aRepondre(),
    donnees: N.dossierDonnees(), vision: vision(), budget: N.lirePerks(), taches: l, // actives d'abord (toutes), puis les finies récentes
    journal: journal(80), catalogue: catalogue(), outils: await outils(), serveur: auj(),
  };
}

module.exports = { RESPONSABLE_PALIERS, ETATS, taches, tachesCarte, paliersVue, nouvelleTache, majTache, message, vision, ecrireVision, paliers, autorisations, autoriserPalier, wishlist, parserWishlist, aRepondre, nouvelleQuestion, repondre, prendre, liberer, journal, catalogue, etat, jalons };
