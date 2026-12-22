// Test de l'Accueil branché sur taches.db (fondation BD, étape 4) : node test-taches-accueil.js
// Base TEMPORAIRE (GROK_TACHES_DB dans %TEMP%, copie WISHLIST.md coupée) : le vrai taches.db n'est jamais ouvert, et le test le vérifie.
// Vérifie : /api/wishlist depuis la base (colonnes, clés, décisions), /api/bureau (finies = finie seulement), le ✓ (valider, rouvrir),
// « Envoyer une demande » (POST /api/taches), les gestes du tri dans la base (et plus rien dans decisions-wishlist.json), les protections.
'use strict';
process.env.GROK_REGLAGE_OBSERVATEUR = JSON.stringify({ anciensAuteurs: ['Atelier (Ancien)'] }); // réglages d'essai : jamais ceux de l'installation
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VRAI = require('../Core/chemins.js').DONNEES_DEFAUT;
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vrais = ['taches.db', 'taches-export.json'].map(n => [n, empreinte(path.join(VRAI, n))]);

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-taches-accueil-'));
// La cible appartient au catalogue temporaire, jamais à une production.
process.env.GROK_DONNEES = path.join(DIR, 'donnees');
process.env.GROK_PROJETS = path.resolve(__dirname, '../Core/projets-essai.json');
const cibleEssai = path.join(DIR, 'donnees', 'catalogue', 'essai.glb');

const DB = path.join(DIR, 'taches.db'), EXPORT = path.join(DIR, 'taches-export.json'), JOURNAL = path.join(DIR, 'decisions-wishlist.json'); // l'ancien journal de tri : ne doit jamais apparaître
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: EXPORT, GROK_TACHES_SANS_MD: '1',
  ACCUEIL_TEMOIN_CLI: '^aucun-cli-en-essai[.]exe$', GROKBOT_STATUS: 'aucun' }); // ni les vrais CLI ni la vraie application GrokBot de ce PC
const T = require('../Core/taches.js');
const portLibre = () => new Promise(ok => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
let port;
function req(methode, chemin, corps, entetes) {
  return new Promise((ok, ko) => {
    const d = corps === undefined ? null : Buffer.from(JSON.stringify(corps));
    const h = Object.assign({ Host: '127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {}, entetes || {});
    const r = http.request({ host: '127.0.0.1', port, method: methode, path: chemin, headers: h }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', x => t += x); res.on('end', () => { let j = {}; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j }); });
    });
    r.on('error', ko); r.end(d || undefined);
  });
}
const get = c => req('GET', c), post = (c, o, e) => req('POST', c, o || {}, e);
const voir = id => { const v = T.voir(id); T.fermer(); return v; };

// ---------- Base d'essai ----------
const H = (qui, action, de, a, note) => ({ quand: '2026-11-21T19:00:00.000Z', qui, action, de_etat: de, a_etat: a, note: note || '' });
const ligne = (id, n, o) => Object.assign({ id, projet: 'utl', titre: id + ' titre', demandeur: 'steve', destinataire: 'alpha', etat: 'envoyee', source: 'import', cree: '2026-11-20T10:00:00.000Z',
  doc: 'utl', section: 'Section A', rang: n, marque: ' ', prefixe: '- [ ] ', ligne: id + ' Souhait numéro ' + n, sous: '', historique: [H('import', 'importer', null, (o && o.etat) || 'envoyee')] }, o || {});
T.importer({
  documents: [{ doc: 'utl', chemin: 'Jeux/essai/WISHLIST.md', projets: ['utl', 'grok-engine'], gabarit: '# Essai\n', empreinte: 'x' }],
  taches: [
    ligne('W-001', 1), ligne('W-002', 2), ligne('W-003', 3), ligne('W-004', 4, { cle: 'tabc1234567', id: 't-hash-4' }),
    ligne('W-005', 5, { etat: 'en-cours', destinataire: 'bravo', marque: '~' }),
    ligne('W-009', 9, { etat: 'bloquee', destinataire: 'bravo', marque: '~' }), // bloquée : colonne à part, pas « En cours » (T-000644)
    ligne('W-006', 6, { etat: 'finie', marque: 'x' }),
    ligne('W-007', 7, { etat: 'validee', marque: 'x', historique: [H('import', 'importer', null, 'finie'), H('steve', 'valider', 'finie', 'validee', 'decisions-wishlist n° 9')] }),
    ligne('W-008', 8, { etat: 'jetee' }),
    { id: 'W-ARCH', projet: 'utl', titre: 'archivée', demandeur: 'steve', etat: 'validee', source: 'import', cree: '2026-11-19T10:00:00.000Z' }, // décision archivée : hors tableau
    { id: 'Tvieille01', projet: 'grok-engine', titre: 'Vieille tâche finie de bot.js', demandeur: 'alpha', destinataire: 'alpha', etat: 'validee', source: 'babillard', cree: '2026-11-19T10:00:00.000Z', fin: '2026-11-19T11:00:00.000Z' },
    { id: 'Tfinie0001', projet: 'grok-engine', titre: 'Pousser les commits', demandeur: 'alpha', destinataire: 'alpha', etat: 'finie', source: 'babillard', cree: '2026-11-21T10:00:00.000Z', fin: '2026-11-21T11:00:00.000Z' },
    { id: 'Tencours01', projet: 'grok-engine', titre: 'Brief en cours', demandeur: 'alpha', destinataire: 'alpha', etat: 'en-cours', source: 'babillard', cree: '2026-11-21T12:00:00.000Z' },
  ],
});
// Alpha travaille vraiment sur Tencours01 : « au travail » = une passe ouverte (table passes).
// reprendre ouvre la passe d'une tâche déjà en cours.
T.reprendre('Tencours01', 'alpha');
// Vision tient un rôle unique (T-000760) : une demande « pour vision » est traduite en ce rôle (jamais un nom stocké).
require('../Core/genie.js').ecrireBot('vision', { role: 'specialiste:vision' });
T.fermer();
const BOTS = 'alpha:Alpha,bravo:Bravo,vision:Vision';

(async () => {
  port = await portLibre();
  const env = Object.assign({}, process.env, {
    WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_POKES: path.join(DIR, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(DIR, 'absent.json'),
    ACCUEIL_PUBLIES: path.join(DIR, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(DIR, 'atelier-webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_PASSES: '', ACCUEIL_CONFLITS: path.join(DIR, 'conflits.json'), GROK_DONNEES: path.join(DIR, 'donnees'), // jamais le vrai conflits.json ni les vraies données
    GROK_PALIERS: path.join(DIR, 'prophetie'), // dossier Prophetie d'essai : aucune copie JSON ne doit y être écrite
  });
  fs.mkdirSync(env.GROK_DONNEES); fs.mkdirSync(env.GROK_PALIERS);
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  let ok = 0; const cas = nom => { ok++; console.log('ok   ' + nom); };
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) { await dodo(400); pret = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false))); }
    assert.ok(pret, "l'instance d'essai ne répond pas : " + sortie);

    // /api/wishlist : colonnes depuis la base, mêmes champs qu'avant
    let r = await get('/api/wishlist'); assert.strictEqual(r.code, 200);
    const C = r.j.colonnes, ids = c => C[c].map(i => i.id);
    assert.deepStrictEqual(ids('afaire'), ['W-001', 'W-002', 'W-003', 'W-004']);
    assert.deepStrictEqual(ids('encours'), ['W-005', 'Tencours01']);
    assert.deepStrictEqual(ids('bloquees'), ['W-009']);
    assert.deepStrictEqual(ids('avalider'), ['W-006', 'W-007', 'Tvieille01', 'Tfinie0001']);
    assert.deepStrictEqual(Object.keys(C.afaire[0]), ['id', 'cle', 'texte', 'section', 'bot', 'responsable', 'source', 'prise', 'decision']);
    assert.strictEqual(C.afaire[3].cle, 'tabc1234567'); // clé d'avant gardée (colonne cle)
    assert.strictEqual(C.encours[0].bot, 'bravo'); assert.strictEqual(C.encours[1].source, 'taches');
    const d7 = C.avalider.find(i => i.id === 'W-007').decision, dv = C.avalider.find(i => i.id === 'Tvieille01').decision;
    assert.strictEqual(d7.action, 'valider'); assert.ok(d7.n > 0); assert.strictEqual(dv.action, 'valider');
    assert.strictEqual(C.avalider.find(i => i.id === 'Tfinie0001').decision, null);
    assert.ok(r.j.ecriture === true && /Genie/.test(r.j.ecriture_note) && r.j.tri.gestes === 1); // bouton « Ajouter un souhait » -> carte -> Genie
    cas('/api/wishlist depuis taches.db : 4 / 2 / 1 bloquée / 4, ordre, clés, décisions (validee = valider), jetée et archivée hors tableau');

    // /api/bureau : finies = « finie » seulement (une vieille validee n'y est plus) ; en cours = base
    r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    let A = r.j.bots.alpha;
    assert.deepStrictEqual(A.finies.map(f => f.id), ['Tfinie0001', 'W-006']); // les finies de SON nom (bot ou souhait), la plus récente d'abord
    assert.deepStrictEqual(A.enCours.map(f => f.id), ['Tencours01']); assert.strictEqual(A.etat, 'travaille');
    assert.deepStrictEqual(r.j.bots.bravo.enCours.map(f => f.id), ['W-005']);
    cas('/api/bureau : Alpha = ses 2 finies (pas la vieille validee), 1 en cours ; Bravo = son souhait en cours');

    // ✓ du panneau : valider une finie
    r = await post('/api/taches/Tfinie0001/valider', { appareil: 'test' });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.tache.etat, 'validee');
    let v = voir('Tfinie0001'); assert.deepStrictEqual(v.historique.slice(-1).map(h => [h.qui, h.action]), [['atelier', 'valider']]);
    r = await post('/api/taches/Tfinie0001/valider', {}); assert.strictEqual(r.code, 409); assert.match(r.j.erreur, /depuis « validee »/);
    r = await post('/api/taches/Tinconnue/valider', {}); assert.strictEqual(r.code, 404);
    await dodo(1500); // l'observateur voit taches-export.json changer
    r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); A = r.j.bots.alpha;
    assert.deepStrictEqual(A.finies.map(f => f.id), ['W-006']); assert.strictEqual(A.etat, 'travaille');
    cas('✓ : POST /api/taches/<id>/valider -> validee (qui atelier), sort des finies ; deuxième ✓ = 409, inconnue = 404');

    // rouvrir : raison obligatoire
    r = await post('/api/taches/Tfinie0001/rouvrir', {}); assert.strictEqual(r.code, 400);
    r = await post('/api/taches/Tfinie0001/rouvrir', { raison: 'pas poussé finalement' }); assert.strictEqual(r.code, 200); assert.strictEqual(r.j.tache.etat, 'envoyee');
    assert.match(voir('Tfinie0001').tache.note, /pas poussé finalement/);
    cas('rouvrir : sans raison = 400 ; avec raison -> envoyee, note gardée');

    // Envoyer une demande
    r = await post('/api/taches', { titre: 'Faire une carte du métro', projet: 'utl', pour: 'vision', details: 'ligne 7' });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.match(r.j.tache.id, /^T-\d{6}$/);
    v = voir(r.j.tache.id);
    assert.deepStrictEqual([v.tache.demandeur, v.tache.palier, v.tache.role, v.tache.source, v.tache.projet, v.tache.etat, v.tache.details], ['steve', 'specialiste', 'specialiste:vision', 'atelier', 'utl', 'envoyee', 'ligne 7']); // « pour » traduit en rôle (T-000760) : aucun nom stocké
    r = await post('/api/taches', { projet: 'utl', pour: 'vision' }); assert.strictEqual(r.code, 400);
    r = await post('/api/taches', { titre: 'x', projet: 'utl', pour: '../alpha' }); assert.strictEqual(r.code, 400);
    r = await post('/api/taches', { titre: 'x', projet: 'Pas Un Projet', pour: 'vision' }); assert.strictEqual(r.code, 400);
    r = await get('/api/taches/projets'); assert.ok(r.j.projets.some(p => p.projet === 'utl') && r.j.projets.some(p => p.projet === 'grok-engine'));
    cas('POST /api/taches -> T-xxxxxx (de steve, source atelier, pour vision) ; titre, bot ou projet invalides = 400 ; projets listés');

    // Case « ⚡ Urgent » : priorité 1 ; urgent non booléen = 400 ; le bureau montre l'urgence du bot
    assert.strictEqual(v.tache.priorite, 2, 'sans urgent : priorité normale');
    r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); assert.ok(!('nUrgentes' in r.j.bots.vision) && !('urgentes' in r.j.bots.vision), 'sans urgente : forme inchangée');
    r = await post('/api/taches', { titre: 'x', projet: 'utl', pour: 'vision', urgent: 'oui' }); assert.strictEqual(r.code, 400); assert.match(r.j.erreur, /urgent/);
    r = await post('/api/taches', { titre: 'x', projet: 'utl', pour: 'vision', urgent: 1 }); assert.strictEqual(r.code, 400);
    r = await post('/api/taches', { titre: 'Réparer la porte du garage tout de suite', projet: 'utl', pour: 'vision', urgent: true });
    assert.strictEqual(r.code, 200, JSON.stringify(r.j)); assert.deepStrictEqual([r.j.tache.priorite, r.j.tache.urgent], [1, true]);
    const tu = r.j.tache.id; assert.strictEqual(voir(tu).tache.priorite, 1);
    r = await post('/api/taches', { titre: 'Pas pressé', projet: 'utl', pour: 'vision', urgent: false }); assert.strictEqual(r.code, 200); assert.strictEqual(r.j.tache.priorite, 2); assert.ok(!('urgent' in r.j.tache));
    r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS));
    assert.strictEqual(r.j.bots.vision.nUrgentes, 1); assert.deepStrictEqual(r.j.bots.vision.urgentes.map(x => x.id), [tu]);
    assert.ok(!('nUrgentes' in r.j.bots.alpha));
    cas('POST /api/taches urgent:true -> priorité 1 (urgent:true en retour) ; urgent non booléen = 400 ; /api/bureau : urgentes + nUrgentes du bot');

    // Protections : Origin étrangère refusée (comme les autres écritures)
    r = await post('/api/taches', { titre: 'pirate', projet: 'utl' }, { Origin: 'http://exemple.com' }); assert.strictEqual(r.code, 403);
    r = await post('/api/taches/W-006/valider', {}, { Origin: 'http://exemple.com' }); assert.strictEqual(r.code, 403);
    assert.strictEqual(voir('W-006').tache.etat, 'finie');
    cas('Origin étrangère : 403, rien écrit');

    // Tri de Steve dans la base
    r = await post('/api/wishlist/geste', { action: 'valider', id: 'W-006', appareil: 'PC' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    const nVal = r.j.entree.n; assert.strictEqual(voir('W-006').tache.etat, 'validee');
    r = await post('/api/wishlist/geste', { action: 'valider', id: 'W-001' }); assert.strictEqual(r.code, 409); assert.match(r.j.erreur, /seul un souhait fait/);
    r = await post('/api/wishlist/geste', { action: 'garder', id: 'W-001', appareil: 'iPad' }); assert.strictEqual(r.code, 200);
    assert.match(voir('W-001').tache.sous, /Gardé au tri \(Steve, /);
    r = await post('/api/wishlist/geste', { action: 'jeter', id: 'W-001' }); assert.strictEqual(r.code, 409); assert.match(r.j.erreur, /déjà trié \(garder/);
    r = await post('/api/wishlist/geste', { action: 'plus-tard', id: 'tabc1234567', appareil: 'iPad' }); assert.strictEqual(r.code, 200); // par la clé d'avant
    assert.strictEqual(voir('t-hash-4').tache.priorite, 3);
    r = await post('/api/wishlist/geste', { action: 'jeter', id: 'W-002', appareil: 'PC' }); assert.strictEqual(r.code, 200); assert.strictEqual(voir('W-002').tache.etat, 'jetee');
    r = await post('/api/wishlist/geste', { action: 'garder', id: 'W-005' }); assert.strictEqual(r.code, 409); assert.match(r.j.erreur, /en cours/);
    r = await get('/api/wishlist'); const dec = i => (r.j.colonnes.afaire.concat(r.j.colonnes.avalider).find(x => x.cle === i) || {}).decision;
    assert.strictEqual(dec('W-001').action, 'garder'); assert.strictEqual(dec('W-001').appareil, 'iPad'); assert.strictEqual(dec('tabc1234567').action, 'plus-tard');
    assert.ok(!r.j.colonnes.afaire.some(i => i.id === 'W-002')); assert.strictEqual(dec('W-006').action, 'valider');
    cas('gestes -> taches.db : valider (validee), garder (sous-ligne), plus-tard (priorité basse, par la clé d\'avant), jeter (jetee) ; 409 comme avant');

    // Annuler : le dernier geste, puis un geste précis
    r = await post('/api/wishlist/geste', { action: 'annuler', appareil: 'PC' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.strictEqual(r.j.entree.geste_annule, 'jeter'); assert.strictEqual(voir('W-002').tache.etat, 'envoyee');
    r = await post('/api/wishlist/geste', { action: 'annuler', annule: nVal }); assert.strictEqual(r.code, 200); assert.strictEqual(voir('W-006').tache.etat, 'finie');
    r = await post('/api/wishlist/geste', { action: 'annuler', annule: nVal }); assert.strictEqual(r.code, 409); assert.match(r.j.erreur, /déjà annulé/);
    r = await post('/api/wishlist/geste', { action: 'annuler' }); assert.strictEqual(r.code, 200); assert.strictEqual(r.j.entree.geste_annule, 'plus-tard');
    assert.strictEqual(voir('t-hash-4').tache.priorite, 2);
    r = await get('/api/wishlist/journal'); assert.strictEqual(r.code, 200);
    const J = r.j.entrees; assert.strictEqual(J[0].action, 'annuler'); assert.ok(J.find(e => e.n === nVal).annulee_par > nVal);
    assert.ok(!fs.existsSync(JOURNAL), 'decisions-wishlist.json ne doit plus être écrit');
    cas('annuler : dernier geste (jeter -> envoyee), un n° précis (valider -> finie), deux fois = 409, plus-tard -> priorité rendue ; journal depuis la base ; decisions-wishlist.json jamais écrit');

    // Genie : la question posée par la base (projet manquant) se voit et se répond depuis le Workshop
    const q0 = T.souhait({ idee: 'Une horloge parlante dans la cafétéria du studio', de: 'steve', par: 'assistant' }); T.fermer();
    assert.strictEqual(q0.resultat, 'question'); assert.strictEqual(q0.question.type, 'projet');
    r = await get('/api/questions'); assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.j.questions.map(q => q.id), [q0.id]);
    assert.strictEqual(r.j.questions[0].souhait.idee, 'Une horloge parlante dans la cafétéria du studio');
    r = await post('/api/questions/' + q0.id + '/repondre', { choix: 'projet:utl' }, { Origin: 'http://exemple.com' }); assert.strictEqual(r.code, 403);
    r = await post('/api/questions/' + q0.id + '/repondre', { choix: 'n-importe-quoi' }); assert.strictEqual(r.code, 400, JSON.stringify(r.j));
    r = await post('/api/questions/' + q0.id + '/repondre', { choix: 'projet:utl' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    // plus de question « quel bot ? » (T-000760) : sans rôle ni palier, la tâche est de palier ouvrier
    assert.strictEqual(r.j.resultat.resultat, 'nouvelle', JSON.stringify(r.j.resultat)); assert.match(r.j.phrase, /^nouvelle T-\d{6}$/);
    const nv = voir(r.j.resultat.id).tache; assert.deepStrictEqual([nv.projet, nv.palier, nv.role, nv.demandeur, nv.titre], ['utl', 'ouvrier', null, 'steve', 'Une horloge parlante dans la cafétéria du studio']);
    assert.ok(voir(nv.id).historique.some(h => h.action === 'repondre' && /Q-\d{4}/.test(h.note)));
    r = await post('/api/questions/' + q0.id + '/repondre', { choix: 'projet:utl' }); assert.strictEqual(r.code, 409);
    r = await get('/api/questions'); assert.deepStrictEqual(r.j.questions, []);
    cas('Genie dans le Workshop : GET /api/questions, réponse (projet ; plus de bot à choisir) -> nouvelle tâche ; Origin étrangère 403, choix inconnu 400, deux fois 409');

    // Question d'un bot (base v4) : même panneau ; état « attente » du bot (bureau) depuis la base ; réponse libre notée sur sa tâche
    const qb = T.questionBot({ de: 'Alpha', question: 'Je pousse maintenant ou après le test ?', options: ['Maintenant', 'Après'], tache: 'Tfinie0001' }); T.fermer();
    r = await get('/api/questions'); assert.deepStrictEqual(r.j.questions.map(q => [q.id, q.type, q.de, q.tache, q.signal]), [[qb.id, 'bot', 'Alpha', 'Tfinie0001', false]]);
    let vu = false;
    for (let k = 0; k < 40 && !vu; k++) { r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); vu = r.j.bots.alpha.questions.some(q => q.id === qb.id); if (!vu) await dodo(100); }
    assert.ok(vu, 'la question doit se voir dans le bureau (bulle ❓, attente)'); assert.strictEqual(r.j.bots.alpha.etat, 'travaille'); // il a aussi une tâche en cours
    r = await post('/api/questions/' + qb.id + '/repondre', { texte: '' }); assert.strictEqual(r.code, 400, JSON.stringify(r.j));
    r = await post('/api/questions/' + qb.id + '/repondre', { texte: 'Après le test,\nmerci' }, { Origin: 'http://exemple.com' }); assert.strictEqual(r.code, 403);
    r = await post('/api/questions/' + qb.id + '/repondre', { texte: 'Après le test,\nmerci' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    assert.strictEqual(r.j.resultat.resultat, 'repondue'); assert.match(r.j.phrase, /réponse notée sur Tfinie0001/);
    assert.match(voir('Tfinie0001').tache.sous, new RegExp('Réponse de Steve à ' + qb.id + ' .* : Après le test, merci'));
    r = await post('/api/questions/' + qb.id + '/repondre', { choix: 'choix:1' }); assert.strictEqual(r.code, 409);
    assert.ok(!fs.existsSync(path.join(DIR, 'prophetie', 'reponses.json')), 'plus de copie JSON des réponses');
    assert.strictEqual(T.questions().find(q => q.id === qb.id).reponse, 'Après le test,\nmerci'); T.fermer();
    vu = true;
    for (let k = 0; k < 40 && vu; k++) { r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); vu = r.j.bots.alpha.questions.some(q => q.id === qb.id); if (vu) await dodo(100); }
    assert.ok(!vu, 'répondue : plus dans le bureau');
    r = await get('/api/questions'); assert.deepStrictEqual(r.j.questions, []);
    // T-000643 : une question de l'observateur (signal) porte signal:true -> le Babillard ne la compte pas comme une attente de Steve
    const qs = T.questionBot({ de: 'Atelier (Ancien)', question: 'Observateur : nouveau conflit vu par l\'observateur du Workshop', tache: 'Tfinie0001' });
    const qsN = T.questionBot({ de: 'Atelier', question: 'Observateur : nouveau conflit vu par l\'observateur du Workshop', tache: 'Tfinie0001' }); T.fermer();
    r = await get('/api/questions'); assert.deepStrictEqual(r.j.questions.map(q => [q.id, q.de, q.signal]), [[qs.id, 'Atelier (Ancien)', true], [qsN.id, 'Atelier', true]]);
    r = await post('/api/questions/' + qs.id + '/repondre', { texte: 'vu' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    r = await post('/api/questions/' + qsN.id + '/repondre', { texte: 'vu' }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
    r = await get('/api/questions'); assert.deepStrictEqual(r.j.questions, []);
    cas('question d\'un bot : panneau (GET /api/questions), bureau depuis la base, réponse libre {texte} notée sur la tâche, aucune copie JSON ; vide 400, Origin 403, deux fois 409');

    // sceau ✔ : une demande de validation d'un bot (base des tâches) monte dans son bureau ; fermée, elle en sort
    const V = require('../Core/validation.js'), oV = {};
    fs.mkdirSync(path.dirname(cibleEssai), { recursive: true });
    fs.writeFileSync(cibleEssai, '');
    const dval = V.demander({ qui: 'alpha', souhait: 'Tfinie0001', outil: 'catalogue', cible: cibleEssai, texte: 'Sceau d\'essai' }, oV);
    assert.strictEqual(dval.tache, 'Tfinie0001'); assert.match(voir('Tfinie0001').tache.sous, /À valider par Steve : « Sceau d'essai »/);
    let sv = [];
    for (let k = 0; k < 40 && !sv.length; k++) { r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); sv = r.j.bots.alpha.validations || []; if (!sv.length) await dodo(150); }
    assert.deepStrictEqual(sv.map(x => x.id), [dval.id]); assert.strictEqual(r.j.bots.alpha.nValidations, 1);
    V.geste({ id: dval.id, geste: 'valider', appareil: 'test' }, oV);
    for (let k = 0; k < 40 && sv.length; k++) { r = await get('/api/bureau?bots=' + encodeURIComponent(BOTS)); sv = r.j.bots.alpha.validations || []; if (sv.length) await dodo(150); }
    assert.deepStrictEqual(sv, []); assert.strictEqual(T.validations({ id: dval.id })[0].etat, 'fermee'); T.fermer();
    cas('sceau ✔ depuis la base : demande d\'un bot (étape « à valider » de sa tâche) dans son bureau, fermée par le geste, dans la base seule');

    const vraisApres = vrais.map(([n]) => [n, empreinte(path.join(VRAI, n))]);
    assert.deepStrictEqual(vraisApres, vrais, 'un vrai registre a changé');
    cas('vrais taches.db, taches-export.json : intacts');
  } catch (e) { console.error(sortie.slice(-3000)); throw e; }
  finally { srv.kill(); T.fermer(); await dodo(300); try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ } }
  console.log('test-taches-accueil : OK (' + ok + ' cas)');
})().catch(e => { console.error(e); process.exit(1); });
