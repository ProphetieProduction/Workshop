// Ressources (crédits des fournisseurs) et réglages du projet, dans classeur.db (ARCHITECTURE.md §3, étape 1, Steve 23 nov. 2026).
// Une source par fait : Databases/Taches/INVENTAIRE-PERKS.json n'est plus qu'un EXPORT réécrit ici après chaque écriture ; vision.json est repris
// une fois dans les réglages (clé projet.vision), puis plus jamais lu.
//
// Module : const R = require('./ressources.js');
//   R.lister()                  -> [{ id, nom, outils[], solde, expiration, jours, reserve, … }]   (jours = jours avant l'expiration)
//   R.voir(nom)                 -> la ressource et son historique (nom, id ou début du nom, sans accents ni casse)
//   R.modifier(nom, champs, qui, note)  -> champs : solde, expiration, reserve, cout_mesure, notes, detail, source, outils, debloque, confirme_par, solde_lu_le, unite
//   R.ajouter({ nom, … }, qui)
//   R.perks()                   -> { ok, fournisseurs: [{ nom, outil_lie, solde, expiration, jours, reserve, cout_mesure, mis_a_jour }] }  (forme lue par les outils)
//   R.reglage(cle, defaut), R.regler(cle, valeur, qui)
//   R.importer()                -> reprend INVENTAIRE-PERKS.json et vision.json si la base n'a encore rien (une seule fois ; rien n'est écrasé)
// CLI    : node Workshop/Core/ressources.js --aide
// Écriture : uniquement par ce module. Steve ou un bot changent un solde par la CLI (--qui), jamais en éditant l'export.
// Codes  : 0 ok, 2 usage, 4 introuvable, 1 autre erreur.
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./classeur.js');

const ENGINE = require('./chemins.js').ENGINE;
const fichierPerks = () => path.resolve(process.env.GROK_PERKS || path.join(require('./chemins.js').DONNEES_DEFAUT, 'INVENTAIRE-PERKS.json'));
const fichierVision = () => path.join(require('./chemins.js').donnees(), 'vision.json');
const maintenant = () => new Date().toISOString();
const erreur = (m, code, statut) => Object.assign(new Error(m), { code_sortie: code || 1, statut: statut || 500 });
const usage = m => erreur(m, 2, 400), introuvable = m => erreur(m, 4, 404);
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const slug = s => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'ressource';
const txt = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 1000);

const CHAMPS = {
  solde: v => v === null || v === '' ? null : (Number.isFinite(+v) ? +v : (() => { throw usage('solde : un nombre (ex. 3030 ou 3.5)'); })()),
  reserve: v => v === null || v === '' ? null : (Number.isFinite(+v) ? +v : (() => { throw usage('reserve : un nombre'); })()),
  expiration: v => txt(v, 300), cout_mesure: v => txt(v, 600), notes: v => txt(v, 2000), detail: v => txt(v, 600), source: v => txt(v, 300),
  unite: v => txt(v, 40) || 'crédits', confirme_par: v => txt(v, 60), solde_lu_le: v => txt(v, 40),
  debloque: v => (v === true || v === 1 || /^(1|oui|vrai|true)$/i.test(String(v))) ? 1 : 0,
  outils: v => JSON.stringify((Array.isArray(v) ? v : String(v || '').split(',')).map(x => txt(x, 60)).filter(Boolean)),
};

function joursAvant(expiration) {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(String(expiration || ''));
  if (!m) return { date: '', jours: null };
  const auj = new Date(); auj.setHours(0, 0, 0, 0);
  return { date: m[0], jours: Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - auj) / 86400000) };
}
function vue(r) {
  if (!r) return null;
  const j = joursAvant(r.expiration);
  return { id: r.id, nom: r.nom, outils: JSON.parse(r.outils || '[]'), source: r.source, solde: r.solde, unite: r.unite, detail: r.detail,
    expiration: r.expiration, expire_le: j.date, jours: j.jours, reserve: r.reserve, cout_mesure: r.cout_mesure, notes: r.notes,
    debloque: !!r.debloque, confirme_par: r.confirme_par, solde_lu_le: r.solde_lu_le, cree: r.cree, maj: r.maj };
}
function trouver(db, nom) {
  const k = norm(nom); if (!k) throw usage('nom de la ressource requis');
  const toutes = db.prepare('SELECT * FROM ressources ORDER BY nom').all();
  const exact = toutes.find(r => r.id === slug(nom) || norm(r.nom) === k);
  if (exact) return exact;
  const l = toutes.filter(r => norm(r.nom).startsWith(k) || r.id.startsWith(slug(nom)));
  if (l.length === 1) return l[0];
  if (l.length > 1) throw usage('« ' + nom + ' » est ambigu : ' + l.map(r => r.nom).join(', '));
  throw introuvable('ressource inconnue : ' + nom + ' (connues : ' + (toutes.map(r => r.nom).join(', ') || 'aucune') + ')');
}

function lister() { importer(); return C.ouvrir().prepare('SELECT * FROM ressources ORDER BY nom').all().map(vue); }
function voir(nom) {
  importer(); const db = C.ouvrir(), r = trouver(db, nom);
  return Object.assign(vue(r), { historique: db.prepare('SELECT quand, qui, champ, avant, apres, note FROM historique_ressources WHERE ressource = ? ORDER BY n').all(r.id).map(h => Object.assign({}, h)) });
}
function exiger(qui) { qui = txt(qui, 40).toLowerCase(); if (!qui) throw usage('--qui requis (steve ou un bot)'); return qui; }

function ajouter(c, qui, opt) {
  qui = exiger(qui); c = c || {};
  const nom = txt(c.nom, 120); if (!nom) throw usage('ajouter : --nom requis');
  const db = C.ouvrir(), q = maintenant();
  let id = slug(nom); while (db.prepare('SELECT 1 FROM ressources WHERE id = ?').get(id)) id += '-2';
  if (db.prepare('SELECT 1 FROM ressources WHERE nom = ?').get(nom)) throw usage('la ressource « ' + nom + ' » existe déjà : modifier');
  const v = {}; for (const k of Object.keys(CHAMPS)) if (c[k] !== undefined) v[k] = CHAMPS[k](c[k]);
  db.prepare('INSERT INTO ressources (id, nom, outils, source, solde, unite, detail, expiration, reserve, cout_mesure, notes, debloque, confirme_par, solde_lu_le, cree, maj) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, nom, v.outils || '[]', v.source || '', v.solde === undefined ? null : v.solde, v.unite || 'crédits', v.detail || '', v.expiration || '', v.reserve === undefined ? null : v.reserve,
      v.cout_mesure || '', v.notes || '', v.debloque || 0, v.confirme_par || '', v.solde_lu_le || '', c.cree || q, q);
  db.prepare('INSERT INTO historique_ressources (ressource, quand, qui, champ, avant, apres, note) VALUES (?,?,?,?,?,?,?)').run(id, q, qui, 'creation', null, v.solde === undefined || v.solde === null ? null : String(v.solde), txt((opt && opt.note) || '', 400));
  if (!(opt && opt.sansExport)) exporter();
  return vue(db.prepare('SELECT * FROM ressources WHERE id = ?').get(id));
}

function modifier(nom, champs, qui, note) {
  qui = exiger(qui); importer();
  const db = C.ouvrir(), r = trouver(db, nom), q = maintenant(), changes = [];
  for (const k of Object.keys(champs || {})) {
    if (!CHAMPS[k]) throw usage('champ inconnu : ' + k + ' (' + Object.keys(CHAMPS).join(', ') + ')');
    const nv = CHAMPS[k](champs[k]), av = r[k];
    if (String(av === null ? '' : av) === String(nv === null ? '' : nv)) continue;
    changes.push([k, av, nv]);
  }
  if (!changes.length) return Object.assign(vue(r), { change: false });
  // Un nouveau solde sans date de lecture : on note maintenant comme date de lecture (le suivi des crédits en dépend).
  if (changes.some(c => c[0] === 'solde') && !changes.some(c => c[0] === 'solde_lu_le')) changes.push(['solde_lu_le', r.solde_lu_le, q]);
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [k, av, nv] of changes) {
      db.prepare('UPDATE ressources SET ' + k + ' = ?, maj = ? WHERE id = ?').run(nv, q, r.id);
      db.prepare('INSERT INTO historique_ressources (ressource, quand, qui, champ, avant, apres, note) VALUES (?,?,?,?,?,?,?)')
        .run(r.id, q, qui, k, av === null || av === undefined ? null : String(av), nv === null ? null : String(nv), txt(note || '', 400));
    }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch (x) { /* déjà annulée */ } throw e; }
  exporter();
  return Object.assign(vue(db.prepare('SELECT * FROM ressources WHERE id = ?').get(r.id)), { change: true, champs: changes.map(c => c[0]) });
}

// Forme lue par les outils (Accueil, Catalogue, fournisseurs.js) : la même qu'avant, calculée depuis la base.
function perks() {
  try {
    const l = lister();
    const maj = l.reduce((m, r) => r.maj > m ? r.maj : m, '');
    return { ok: true, fournisseurs: l.map(r => ({ nom: r.nom, outil_lie: r.outils.join(', '), outils: r.outils, solde: r.solde, unite: r.unite, expiration: r.expire_le || r.expiration,
      jours: r.jours, reserve: r.reserve === null ? 0 : r.reserve, cout_mesure: r.cout_mesure, mis_a_jour: maj.slice(0, 10) })) };
  } catch (e) { return { ok: false, erreur: e.message, fournisseurs: [] }; }
}

// ---------- Réglages ----------
function reglage(cle, defaut) {
  importer();
  const r = C.ouvrir().prepare('SELECT valeur FROM reglages WHERE cle = ?').get(String(cle));
  if (!r) return defaut;
  try { return JSON.parse(r.valeur); } catch (e) { return defaut; }
}
function regler(cle, valeur, qui) {
  qui = exiger(qui); cle = txt(cle, 80); if (!cle) throw usage('clé requise');
  C.ouvrir().prepare('INSERT INTO reglages (cle, valeur, qui, maj) VALUES (?,?,?,?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur, qui = excluded.qui, maj = excluded.maj')
    .run(cle, JSON.stringify(valeur === undefined ? null : valeur), qui, maintenant());
  return valeur;
}

// ---------- Reprise unique et export ----------
// La première fois seulement (table vide, réglage absent) : reprend INVENTAIRE-PERKS.json et vision.json. Rien n'est écrasé ensuite.
let reprisFait = '';
function importer() {
  const db = C.ouvrir(), cle = C.fichierBase();
  if (reprisFait === cle) return { deja: true };
  reprisFait = cle;
  const R = { ressources: 0, vision: false };
  if (!db.prepare('SELECT 1 FROM ressources LIMIT 1').get() && !db.prepare("SELECT 1 FROM reglages WHERE cle = 'ressources.reprises'").get()) {
    let j = null; try { j = JSON.parse(fs.readFileSync(fichierPerks(), 'utf8').replace(/^﻿/, '')); } catch (e) { j = null; }
    if (j && Array.isArray(j.fournisseurs)) {
      for (const p of j.fournisseurs) {
        if (j.mis_a_jour && !p.solde_lu_le) p.solde_lu_le = j.mis_a_jour;
        ajouter({ nom: p.nom, outils: p.outils || (p.outil_lie ? [p.outil_lie] : []), source: p.source, solde: p.solde_total, detail: p.detail,
          expiration: p.expiration_abonnement || p.expiration, reserve: p.reserve_voulue, cout_mesure: p.cout_mesure, notes: p.notes,
          debloque: p.debloque, confirme_par: p.confirme_par, solde_lu_le: p.solde_lu_le }, 'importation', { note: 'repris de ' + path.relative(ENGINE, fichierPerks()).split(path.sep).join('/'), sansExport: true });
        R.ressources++;
      }
      regler('ressources.a_ajouter', Array.isArray(j.a_ajouter) ? j.a_ajouter : [], 'importation');
    }
    regler('ressources.reprises', { le: maintenant(), depuis: path.relative(ENGINE, fichierPerks()).split(path.sep).join('/'), n: R.ressources }, 'importation');
    if (R.ressources) exporter();
  }
  if (!db.prepare("SELECT 1 FROM reglages WHERE cle = 'projet.vision'").get()) {
    let v = null; try { v = JSON.parse(fs.readFileSync(fichierVision(), 'utf8').replace(/^﻿/, '')); } catch (e) { v = null; }
    regler('projet.vision', Object.assign({ titre: '', resume: '', theme: '', jam_fin: '' }, v || {}), 'importation'); R.vision = !!v;
  }
  return R;
}
// Export lisible (ancien format, pour les humains et les vieux lecteurs) : JAMAIS lu comme source. Pas d'export pour une base d'essai
// ou un dossier de données d'essai (GROK_DONNEES) sans GROK_PERKS (le vrai fichier ne bouge pas).
function exporter() {
  if ((process.env.GROK_CLASSEUR_DB || require('./chemins.js').donneesEssai()) && !process.env.GROK_PERKS) return false;
  const db = C.ouvrir(), l = db.prepare('SELECT * FROM ressources ORDER BY nom').all().map(vue);
  const a = db.prepare("SELECT valeur FROM reglages WHERE cle = 'ressources.a_ajouter'").get();
  const o = { '_lisez-moi': "EXPORT de classeur.db (table ressources), réécrit par " + require('./chemins.js').PROGRAMME_REL + "/noyau/ressources.js après chaque changement. NE PAS MODIFIER À LA MAIN : un changement ici est perdu. Changer un solde : " + require('./chemins.js').commande('Core/ressources.js') + " modifier \"<nom>\" --solde <n> --qui <toi>.",
    mis_a_jour: l.reduce((m, r) => r.maj > m ? r.maj : m, '').slice(0, 10), format: 3,
    fournisseurs: l.map(r => ({ nom: r.nom, outils: r.outils, outil_lie: r.outils.join(', '), source: r.source, solde_total: r.solde, unite: r.unite, detail: r.detail,
      expiration: r.expiration, reserve_voulue: r.reserve, cout_mesure: r.cout_mesure, notes: r.notes, debloque: r.debloque, confirme_par: r.confirme_par || null, solde_lu_le: r.solde_lu_le })),
    a_ajouter: a ? JSON.parse(a.valeur) : [] };
  const f = fichierPerks(), t = JSON.stringify(o, null, 2) + '\n';
  let avant = null; try { avant = fs.readFileSync(f, 'utf8'); } catch (e) { /* pas encore */ }
  if (avant === t) return false;
  fs.writeFileSync(f + '.tmp', t, 'utf8'); fs.renameSync(f + '.tmp', f);
  return true;
}

module.exports = { lister, voir, ajouter, modifier, perks, reglage, regler, importer, exporter, CHAMPS: Object.keys(CHAMPS) };

// ---------- Ligne de commande ----------
const AIDE = `ressources.js : crédits des fournisseurs et réglages du projet (classeur.db). Une ligne par ressource ; --json pour du JSON.
  liste                                         toutes les ressources : solde, jours avant l'expiration, outils
  voir "<nom>"                                  une ressource et l'historique de ses changements
  modifier "<nom>" --qui <toi> [--solde n] [--expiration "2026-11-25"] [--reserve n] [--notes "…"] [--cout_mesure "…"]
           [--outils "Catalogue,Crazy Threads"] [--debloque oui|non] [--confirme_par x] [--solde_lu_le iso] [--note "pourquoi"]
  ajouter --nom "<nom>" --qui <toi> [mêmes champs]
  reglage <cle>                                 lit un réglage (ex. projet.vision)
  regler <cle> '<json>' --qui <toi>             écrit un réglage
  exporter                                      réécrit ${path.relative(ENGINE, fichierPerks()).split(path.sep).join('/')} (fait aussi après chaque changement)
${path.relative(ENGINE, fichierPerks()).split(path.sep).join('/')} est un EXPORT : ne jamais l'éditer à la main.`;
function cli(argv) {
  const pos = [], o = {};
  for (let i = 0; i < argv.length; i++) { const a = argv[i];
    if (a === '--json' || a === '--aide' || a === '-h') { o[a.replace(/^-+/, '')] = true; continue; }
    if (a.startsWith('--')) { const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) throw usage(a + ' attend une valeur'); o[a.slice(2)] = v; i++; continue; }
    pos.push(a); }
  const cmd = pos.shift(), J = !!o.json, out = x => process.stdout.write(x + '\n');
  if (!cmd || o.aide || o.h) { out(AIDE); return cmd ? 0 : 2; }
  if (o.qui) { try { require('./taches.js').noterContact(o.qui, 'ressources ' + cmd); } catch (e) { /* signe de vie seulement */ } }
  const ligne = r => r.nom + ' : ' + (r.solde === null ? 'solde inconnu' : r.solde + ' ' + r.unite) + (r.jours === null ? '' : r.jours < 0 ? ' · expiré depuis ' + -r.jours + ' j' : ' · expire dans ' + r.jours + ' j') +
    (r.outils.length ? ' · ' + r.outils.join(', ') : '') + (r.solde_lu_le ? ' · lu le ' + r.solde_lu_le.slice(0, 10) : '');
  if (cmd === 'liste') { const l = lister(); out(J ? JSON.stringify(l) : l.length ? l.map(ligne).join('\n') : '(aucune)'); return 0; }
  if (cmd === 'voir') { const r = voir(pos.join(' ')); if (J) out(JSON.stringify(r)); else { out(ligne(r)); for (const h of r.historique) out('  ' + h.quand + ' ' + h.qui + ' ' + h.champ + ' : ' + (h.avant === null ? '-' : h.avant) + ' -> ' + (h.apres === null ? '-' : h.apres) + (h.note ? ' (' + h.note + ')' : '')); } return 0; }
  const champs = {}; for (const k of Object.keys(CHAMPS)) if (o[k] !== undefined) champs[k] = o[k];
  if (cmd === 'modifier') { const r = modifier(pos.join(' '), champs, o.qui, o.note); out(J ? JSON.stringify(r) : (r.change ? 'modifié (' + r.champs.join(', ') + ') : ' : 'rien à changer : ') + ligne(r)); return 0; }
  if (cmd === 'ajouter') { const r = ajouter(Object.assign({ nom: o.nom }, champs), o.qui, { note: o.note }); out(J ? JSON.stringify(r) : 'ajoutée : ' + ligne(r)); return 0; }
  if (cmd === 'reglage') { out(JSON.stringify(reglage(pos[0], null), null, J ? 0 : 1)); return 0; }
  if (cmd === 'regler') { let v; try { v = JSON.parse(pos[1]); } catch (e) { throw usage('regler <cle> \'<json>\' : valeur JSON invalide'); } regler(pos[0], v, o.qui); out('réglé : ' + pos[0]); return 0; }
  if (cmd === 'exporter') { out(exporter() ? 'export réécrit' : 'export inchangé'); return 0; }
  throw usage('commande inconnue : ' + cmd + ' (--aide)');
}
if (require.main === module) {
  try { process.exitCode = cli(process.argv.slice(2)); }
  catch (e) { console.error('ressources : ' + e.message); process.exitCode = e.code_sortie || 1; }
}
