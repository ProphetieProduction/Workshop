// Validation en un clic : un bot demande à Proprietaire de confirmer un livrable (modèle 3D, toune, image…), Proprietaire décide dans l'outil.
// Source de vérité (base v5, 21 nov. 2026, 20 h 07) : taches.db, table validations (noyau/taches.js) ; la demande est une étape
// « à valider par Proprietaire » de la tâche du bot (souhait = id ou clé de la tâche), liée à l'élément (outil + cible).
// La base fait foi, seule : l'ancien registre en lignes JSON (copie de compatibilité) a été retiré au ménage du 22 nov. 2026,
// plus rien n'est écrit ni lu à côté. Le geste rendu garde la même forme :
//   { type:"geste", id, quand, geste: valider|annuler|modifier, note?, base: { ... }, notes_element? }
// Une demande est ouverte tant qu'aucun geste ne la ferme. Aucun jeton : tout est du code.
//
//   node Tools/Workshop/Core/validation.js demander --qui <bot> --souhait CAM-22 --outil catalogue --cible <chemin> --texte "Greta v4"
//   node Tools/Workshop/Core/validation.js lister [--qui <bot>] [--json]
//   node Tools/Workshop/Core/validation.js --aide
//
// Les gestes ne passent PAS par la ligne de commande (seul Proprietaire décide) : route POST /api/validation/geste du Catalogue et du Jukebox.
// Chaque geste écrit D'ABORD dans la base unique (noyau/taches.js, taches.db), au nom du Workshop (Proprietaire, 21 nov. 2026, 17 h 04) :
//   valider  -> la tâche liée (--souhait : id ou clé) passe à « validee » (tri du Workshop) ; sans tâche liée, une décision est notée
//               (tâche « Validé en un clic : … » de Proprietaire, aussitôt validée) ;
//   annuler  -> la tâche liée est jetée ; sans tâche liée, décision notée (tâche aussitôt jetée) ;
//   modifier -> une NOUVELLE tâche de Proprietaire (source atelier) pour le bot qui a demandé la validation, projet de la tâche liée
//               (sinon déduit de la cible), parent = la tâche liée, qui reçoit une sous-ligne de renvoi. Par `ajouter`, pas par Genie :
//               la demande vise une tâche connue, Genie la fusionnerait dans cette même tâche.
// Une seule transaction : base en panne ou refus = geste refusé (503/409), rien écrit nulle part, la demande reste ouverte.
// Tests : GROK_TACHES_DB vers une base temporaire.
'use strict';
const fs = require('fs');
const path = require('path');
const N = require('./noyau.js'); // catalogue de la liste de tâches (dossierCatalogue suit GROK_DONNEES)

const ENGINE = require('./chemins.js').ENGINE;
const OUTILS = { catalogue: 'Catalogue', jukebox: 'Jukebox' }; // outils qui ont le lien profond et la barre de validation
const ET = require('./etats.js'); // états de la demande (a-valider, fermee) et gestes : liste fermée unique
const GESTES = ET.GESTE_VALIDATION.action; // geste de Proprietaire -> action dans la base (valider, jeter : tri du Workshop)
const EXT = { '.glb': 'modele', '.gltf': 'modele', '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.webp': 'image',
  '.wav': 'audio', '.mp3': 'audio', '.ogg': 'audio', '.m4a': 'audio', '.flac': 'audio' };
const MIME = { '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };

const err = (m, statut) => Object.assign(new Error(m), { statut: statut || 400 });
const txt = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

function isoTo(d) { // ISO 8601 avec le décalage réel de America/Toronto (même calcul que l'Accueil et la liste de tâches)
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(d).forEach(x => { p[x.type] = x.value; });
  const loc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const min = Math.round((loc - Math.floor(d.getTime() / 1000) * 1000) / 60000), a = Math.abs(min);
  return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':' + p.second + (min < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
}

// ---------- Registre : la base seule (taches.db, table validations) ----------
// o : gardé pour la compatibilité des appels (ignoré).
function lire(o) { // { demandes: Map id -> demande + { geste }, illisibles: 0 } depuis la base
  return { demandes: new Map(T().validations().map(d => [d.id, d])), illisibles: 0 };
}
function ouvertes(o) { return T().validations({ ouvertes: true }); }

// Cible : sous Productions\Games du studio, ou dans le catalogue de la liste de tâches. Relatif à Grok_Engine, ou absolu.
// Un chemin qui existe ailleurs, ou un lien qui sort de ces deux arbres, ne résout pas (null).
function sousRacine(racine, fichier) {
  const rel = path.relative(racine, fichier);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
function dansArbre(fichier) {
  const racines = [require('../../../Launcher/Storage/studio').resoudre(ENGINE, 'Productions/Games'), path.join(ENGINE, 'Jeux'), N.dossierCatalogue()].map(r => { try { return fs.realpathSync(r); } catch (e) { return path.resolve(r); } });
  return racines.some(r => sousRacine(r, fichier));
}
function resoudreCible(cible) {
  const c = String(cible || '').trim(); if (!c || c.split(/[\\/]/).includes('..')) return null;
  const essais = path.isAbsolute(c) ? [c] : [path.join(ENGINE, c)];
  for (const p of essais) {
    let reel; try { reel = fs.realpathSync(p); } catch (e) { continue; }
    if (dansArbre(reel)) return reel;
  }
  return null;
}
function demander(a, o) {
  const bot = txt(a.qui || a.bot, 40).toLowerCase(), souhait = txt(a.souhait, 40), outil = txt(a.outil, 20).toLowerCase(), cible = txt(a.cible, 400), texte = txt(a.texte, 300);
  if (!bot) throw err('--qui manquant (nom du bot)');
  if (!souhait) throw err('--souhait manquant (id du souhait, ex. CAM-22)');
  if (!OUTILS[outil]) throw err('--outil inconnu : ' + (outil || '(vide)') + ' (permis : ' + Object.keys(OUTILS).join(', ') + ')');
  if (!cible) throw err('--cible manquante (chemin sous Productions/Games/ ou dans le catalogue)');
  if (!texte) throw err('--texte manquant (ce que Proprietaire doit voir, ex. « Greta v4 »)');
  if (!resoudreCible(cible)) throw err('cible introuvable : ' + cible, 404);
  let v; try { v = T().demanderValidation({ bot, souhait, outil, cible, texte, quand: isoTo(new Date()) }); }
  catch (e) { throw err(e.statut === 409 ? e.message : 'la base des tâches refuse la demande (rien écrit) : ' + e.message, e.statut === 409 ? 409 : 503); }
  const d = { type: 'demande', id: v.id, quand: v.quand, bot: v.bot, souhait: v.souhait, outil: v.outil, cible: v.cible, texte: v.texte };
  return Object.assign({}, d, { tache: v.tache });
}

// ---------- Base : taches.db (taches.js) ----------
const T = () => require('./taches.js');
const QUI = 'atelier'; // l'outil agit au nom de Proprietaire (même droit que le tri de l'Accueil)
const nomOutil = d => OUTILS[d.outil] || d.outil;
function tacheLiee(souhait) { // la tâche visée par la demande (id T-… ou clé W-123, CAM-22…), ou null
  if (!souhait) return null;
  try { return T().voir(souhait).tache; } catch (e) { if (e.statut === 404) return null; throw e; }
}
function projetDe(d, t) { // projet de la tâche liée, sinon celui dont le dossier contient la cible (table projects, T-000759)
  if (t && t.projet) return t.projet;
  const p = require('./projets.js').duChemin(null, String(d.cible || '').replace(/\\/g, '/'));
  if (!p) throw Object.assign(new Error('cible hors de tout projet connu (table projects) : ' + d.cible), { statut: 409 });
  return p.cle;
}
const decrire = d => 'Validation en un clic (' + nomOutil(d) + ', ' + d.id + ', demandée par ' + d.bot + ') : « ' + d.texte + ' », ' + d.cible + '.';
// Écrit le geste dans la base, en une transaction. Renvoie ce qui a été fait (registre, barre). Erreur 503 (ou 409) si la base refuse.
function versBase(o, d, g, note) {
  const B = T(), appareil = 'Validation en un clic (' + nomOutil(d) + ')';
  const h = x => require('crypto').createHash('sha256').update(x).digest('hex');
  const cle = h('validation#' + d.id); // une décision par demande (ids uniques dans la base)
  const proposition = h(JSON.stringify([d.souhait, d.cible, d.texte, g, note]));
  try { return B.decisionUnique(cle, proposition, () => { // tout ou rien ; un retry ne crée pas de doublon
    const t = tacheLiee(d.tache || d.souhait);
    if (g === 'modifier') {
      const n = B.ajouter({ projet: projetDe(d, t), titre: 'Modifier « ' + d.texte + ' » : ' + note, demandeur: 'proprietaire', destinataire: d.bot, source: 'atelier',
        parent: t ? t.id : undefined, details: decrire(d) + (t ? ' Tâche d\'origine : ' + t.id + '.' : ' Aucune tâche liée (' + (d.souhait || 'sans souhait') + ').') + '\nNote de Proprietaire : ' + note });
      if (t) B.noter(t.id, QUI, 'Proprietaire demande une modification (' + appareil + ') : ' + note + ' -> ' + n.id);
      return { action: 'nouvelle', tache: n.id, liee: t ? t.id : null, pour: d.bot, projet: n.projet };
    }
    const action = GESTES[g]; // valider | jeter
    if (t && (t.etat === (action === 'valider' ? 'validee' : 'jetee') || t.etat === 'fusionnee')) { // rien à trier : on garde la trace
      B.noter(t.id, QUI, (action === 'valider' ? 'Validé' : 'Annulé') + ' par Proprietaire (' + appareil + ', ' + d.id + ')' + (t.etat === 'fusionnee' ? ' ; la tâche est fusionnée dans ' + (t.parent || '?') : ''));
      return { action: 'noter', tache: t.id, deja: t.etat };
    }
    // Le tri ne valide qu'une tâche finie : un livrable que Proprietaire valide est fini, même si le bot ne l'avait pas encore marqué.
    const finir = id => { if (action === 'valider' && B.OUVERTS.includes(B.voir(id).tache.etat)) B.changer(id, 'finir', QUI, 'Livrable validé par Proprietaire (' + appareil + ', ' + d.id + ')'); };
    // Annuler un livrable fini : le tri ne jette qu'un souhait à faire, la transition « jeter » accepte aussi une tâche finie.
    if (t && action === 'jeter' && t.etat === 'finie') { B.changer(t.id, 'jeter', QUI, 'Annulé par Proprietaire (' + appareil + ', ' + d.id + ')'); return { action, tache: t.id }; }
    if (t) { finir(t.id); B.trier({ id: t.id, action, qui: QUI, appareil, validation: d.id }); return { action, tache: t.id }; }
    const n = B.ajouter({ projet: projetDe(d), titre: (action === 'valider' ? 'Validé' : 'Annulé') + ' en un clic : « ' + d.texte + ' »', demandeur: 'proprietaire', destinataire: d.bot, source: 'atelier',
      details: decrire(d) + ' Aucune tâche liée (' + (d.souhait || 'sans souhait') + ') : décision notée.' });
    finir(n.id); B.trier({ id: n.id, action, qui: QUI, appareil });
    return { action, tache: n.id, decision: true };
  }); } catch (e) { throw err('le geste n\'a pas pu être confirmé dans la base (la demande reste ouverte ; réessaie sans double tâche) : ' + e.message, e.statut === 409 ? 409 : 503); }
}

// Les anciens appels à correctionVersBase empruntent le même chemin que les outils.
// Une tâche porte un rôle ou un palier, jamais un nom de bot (T-000760) : le bot qui tient le rôle est dans le registre (bots.role).
// outil -> rôle unique (jamais un nom de bot). Défaut du programme : les rôles d'aujourd'hui ; l'installation peut le remplacer dans sa config
// (clé « responsables » de workshop.json, ou Database/Taches/responsables.json).
const RESPONSABLES = require('./chemins.js').reglage('responsables', { catalogue: 'specialiste:assets', tricatalogue: 'specialiste:assets', perfectmotion: 'specialiste:assets' });
const responsableDe = outil => RESPONSABLES[String(outil || '').trim().toLowerCase()] || undefined;
function correctionVersBase(c = {}) {
  return require('./objets.js').correctif({...c,cible:c.cible || c.chemin});
}

// Geste de Proprietaire. noter(cibleAbs, note) : mécanisme de notes de l'outil (Modifier), facultatif -> { ok, ou } | { ok:false, raison }.
function geste(a, o, noter) {
  const id = txt(a.id, 40), g = txt(a.geste, 20).toLowerCase(), note = txt(a.note, 1000);
  if (!GESTES[g]) throw err('geste inconnu (valider | annuler | modifier)');
  if (g === 'modifier' && !note) throw err('Modifier demande une note : dis ce qu\'il faut changer');
  const L = lire(o), d = L.demandes.get(id);
  if (!d) throw err('demande ' + (id || '(vide)') + ' introuvable', 404);
  if (d.etat !== ET.VALIDATION.A_VALIDER) throw err('demande ' + id + ' déjà fermée (' + (d.geste ? d.geste.geste + ', ' + d.geste.quand : d.etat) + ')', 409); // l'état, pas la présence d'un geste
  if (a.outil && d.outil !== a.outil) throw err('cette demande se traite dans ' + (OUTILS[d.outil] || d.outil), 409);
  const quand = isoTo(new Date());
  // d'abord la base, en UNE transaction : les effets du geste (versBase) et la fermeture de la demande ; refus = rien écrit nulle part
  let base; try { base = T().enLot(() => { const b = versBase(o, d, g, note); T().fermerValidation(id, Object.assign({ id, quand, geste: g }, note ? { note } : {}, { base: b })); return b; }); }
  catch (e) { throw e.statut === 503 || /la demande reste ouverte/.test(e.message) ? e : err('le geste n\'a pas pu être confirmé dans la base (la demande reste ouverte) : ' + e.message, e.statut === 409 ? 409 : 503); }
  let notes = null;
  if (g === 'modifier' && typeof noter === 'function') { const c = resoudreCible(d.cible); try { notes = c ? noter(c, note, d) : { ok: false, raison: 'cible introuvable' }; } catch (e) { notes = { ok: false, raison: e.message }; } }
  const ligne = Object.assign({ type: 'geste', id, quand, geste: g }, note ? { note } : {}, { base },
    notes ? { notes_element: notes.ok ? { ou: notes.ou } : { ecrit: false, raison: notes.raison } } : {});
  return { ok: true, geste: ligne, demande: d };
}

// ---------- Routes partagées (Catalogue, Jukebox) ----------
// gerer(methode, chemin, params, corps, { outil, noter }) -> { code, json } | { code, fichier, type } | null (pas une route de validation)
const CLIENT = require('./installation').resolve('Launcher/Interface', 'validation-barre.js');
function vue(d) {
  const c = resoudreCible(d.cible); let type = 'dossier', nom = path.basename(String(d.cible));
  if (c) { try { if (fs.statSync(c).isFile()) type = EXT[path.extname(c).toLowerCase()] || 'fichier'; } catch (e) { /* */ } }
  return Object.assign({}, d, { existe: !!c, type_cible: c ? type : 'absente', nom, geste: d.geste || null, ouverte: d.etat === ET.VALIDATION.A_VALIDER });
}
function gerer(methode, p, params, corps, opt) {
  opt = opt || {};
  if (methode === 'GET' && p === '/validation-barre.js') return { code: 200, fichier: CLIENT, type: 'text/javascript; charset=utf-8' };
  if (methode === 'GET' && p === '/api/validation') {
    const d = lire(opt).demandes.get(String(params.get('id') || ''));
    if (!d) return { code: 404, json: { erreur: 'demande ' + (params.get('id') || '') + ' introuvable (base des tâches)' } };
    return { code: 200, json: { ok: true, demande: vue(d), notes_possibles: !!opt.noter } };
  }
  if (methode === 'GET' && p === '/api/validation/fichier') { // seulement le fichier visé par une demande du registre
    const d = lire(opt).demandes.get(String(params.get('id') || '')); const c = d && resoudreCible(d.cible);
    if (!c) return { code: 404, json: { erreur: 'cible introuvable' } };
    const ext = path.extname(c).toLowerCase();
    try { if (!fs.statSync(c).isFile() || !MIME[ext]) return { code: 415, json: { erreur: 'type non affichable' } }; } catch (e) { return { code: 404, json: { erreur: 'cible introuvable' } }; }
    return { code: 200, fichier: c, type: MIME[ext] };
  }
  if (methode === 'POST' && p === '/api/validation/geste') {
    try { const r = geste(Object.assign({}, corps || {}, { outil: opt.outil }), opt, opt.noter); return { code: 200, json: { ok: true, geste: r.geste, demande: vue(Object.assign({}, r.demande, { geste: r.geste, etat: ET.VALIDATION.FERMEE })) } }; }
    catch (e) { return { code: e.statut || 500, json: { erreur: e.message } }; }
  }
  return null;
}
// Envoie la réponse de gerer() (JSON, ou fichier avec plages pour l'audio et les modèles).
function repondre(req, res, r) {
  if (r.json) { const b = Buffer.from(JSON.stringify(r.json), 'utf8'); res.writeHead(r.code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' }); return res.end(b); }
  fs.stat(r.fichier, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('introuvable'); }
    const base = { 'Content-Type': r.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      let a = m[1] === '' ? st.size - parseInt(m[2], 10) : parseInt(m[1], 10), z = m[1] === '' || m[2] === '' ? st.size - 1 : Math.min(parseInt(m[2], 10), st.size - 1);
      if (isNaN(a) || a < 0 || a > z) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, Object.assign({ 'Content-Range': 'bytes ' + a + '-' + z + '/' + st.size, 'Content-Length': z - a + 1 }, base));
      return fs.createReadStream(r.fichier, { start: a, end: z }).pipe(res);
    }
    res.writeHead(200, Object.assign({ 'Content-Length': st.size }, base));
    fs.createReadStream(r.fichier).pipe(res);
  });
}
// Dossier d'article (fiche.json) qui contient la cible, en remontant jusqu'à « limite » (exclue). null si aucun.
function articleDe(cible, limite) {
  let d = cible; try { if (fs.statSync(d).isFile()) d = path.dirname(d); } catch (e) { return null; }
  for (let k = 0; k < 6; k++) {
    if (limite && !limite(d)) return null;
    if (fs.existsSync(require('./catalogue.js').fichePath(d))) return d;
    const p = path.dirname(d); if (p === d) return null; d = p;
  }
  return null;
}

// ---------- Ligne de commande ----------
function aide() {
  return [
    'Validation en un clic (registre : taches.db, table validations, via noyau/taches.js)',
    '  ' + require('./chemins.js').commande('Core/validation.js') + ' demander --qui <bot> --souhait <id> --outil <' + Object.keys(OUTILS).join('|') + '> --cible <chemin|id> --texte "..."',
    '  ' + require('./chemins.js').commande('Core/validation.js') + ' lister [--qui <bot>] [--json]     demandes ouvertes (la base ; aussi dans taches.js mes)',
    '  La demande devient une étape « À valider par Proprietaire » de la tâche --souhait (id ou clé) dans taches.db (seule source).',
    '  Cible : chemin sous Grok_Engine\\Productions\\Games ou dans le catalogue de la liste de tâches (ex. Productions/Games/<projet>/...), qui doit exister.',
    '  Refus : doublon ouvert (même bot, souhait et cible). Les gestes (valider, annuler, modifier) sont réservés à Proprietaire, dans l\'outil, et vont dans taches.db.',
    '  Codes : 0 ok, 1 refus ou erreur, 2 usage. Tests : GROK_TACHES_DB (base temporaire).',
  ].join('\n');
}
function args(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x === '--aide' || x === '-h' || x === '--help') a.aide = true;
    else if (x === '--json') a.json = true;
    else if (x.startsWith('--')) { const v = argv[i + 1]; if (v === undefined || v.startsWith('--')) throw err(x + ' attend une valeur'); a[x.slice(2)] = v; i++; }
    else a._.push(x);
  }
  return a;
}
function main() {
  let a; try { a = args(process.argv.slice(2)); } catch (e) { console.error(e.message + '\n' + aide()); process.exit(2); }
  const cmd = a._[0];
  if (a.aide || !cmd) { console.log(aide()); process.exit(a.aide ? 0 : 2); }
  const o = {};
  try {
    if (cmd === 'demander') {
      const d = demander(a, o);
      console.log(a.json ? JSON.stringify(d) : 'Demande ' + d.id + ' déposée : ' + d.bot + ' · ' + d.souhait + (d.tache ? ' (étape « à valider par Proprietaire » de ' + d.tache + ')' : ' (aucune tâche trouvée pour ce souhait)') + ' · ' + d.outil + ' · ' + d.cible + ' · « ' + d.texte + ' »');
    } else if (cmd === 'lister') {
      const l = ouvertes(o).filter(d => !a.qui || String(d.bot).toLowerCase() === String(a.qui).toLowerCase()).map(vue);
      if (a.json) console.log(JSON.stringify(l, null, 1));
      else if (!l.length) console.log('Aucune demande ouverte.');
      else for (const d of l) console.log(d.id + '  ' + d.bot + '  ' + d.souhait + (d.tache && d.tache !== d.souhait ? ' [' + d.tache + ']' : '') + '  ' + d.outil + '  « ' + d.texte + ' »  ' + d.cible + (d.existe ? '' : '  (CIBLE ABSENTE)'));
    } else { console.error('commande inconnue : ' + cmd + '\n' + aide()); process.exit(2); }
  } catch (e) { console.error('Refusé : ' + e.message); process.exit(1); }
}
if (require.main === module) main();

module.exports = { OUTILS, GESTES, RESPONSABLES, responsableDe, tacheLiee, projetDe, correctionVersBase, lire, ouvertes, demander, geste, gerer, repondre, articleDe, resoudreCible, vue, isoTo };
