// Test : la liste de tâches lit la base pour la carte « Tâches des bots », les lignes de la wishlist et les bots du palier (22 nov. 2026).
//   node Workshop/Core/test-liste-base.js
// Base TEMPORAIRE (GROK_TACHES_DB) et paliers.json d'essai (GROK_PALIERS) dans %TEMP% :
// les vrais fichiers ne sont ni ouverts en écriture ni modifiés (empreintes vérifiées).
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const RACINE = path.resolve(__dirname, '..', '..');
const VRAIS = [path.join(require('./chemins.js').DONNEES_DEFAUT, 'taches.db'), path.join(require('./chemins.js').DONNEES_DEFAUT, 'taches-export.json'), path.join(require('./chemins.js').DONNEES_DEFAUT, 'paliers.json'),
  path.join(RACINE, 'Jeux', 'Underground-Trash-Life', 'Docs', 'WISHLIST.md'), path.join(RACINE, '..', 'Jeux', 'Underground-Trash-Life', 'Docs', 'WISHLIST.md')];
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const avant = VRAIS.map(empreinte);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-liste-base-'));
const PRO = path.join(DIR, 'prophetie'); fs.mkdirSync(PRO);
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1',
  GROK_WISHLIST: path.join(DIR, 'WISHLIST.md'), GROK_PALIERS: PRO, GROK_DONNEES: path.join(DIR, 'donnees') });
fs.mkdirSync(process.env.GROK_DONNEES);
const T = require('./taches.js');
let ok = 0; const cas = nom => { ok++; console.log('ok   ' + nom); };

// ---------- Base d'essai ----------
const H = (a) => [{ quand: '2026-11-21T19:00:00.000Z', qui: 'import', action: 'importer', de_etat: null, a_etat: a, note: '' }];
const souhait = (id, n, etat, dest) => ({ id, projet: 'utl', titre: id + ' souhait ' + n, demandeur: 'steve', destinataire: dest || null, etat, source: 'import', cree: '2026-11-20T10:00:00.000Z',
  doc: 'utl', section: 'Essai', rang: n, marque: ' ', prefixe: '- [ ] ', ligne: id + ' Souhait numéro ' + n, sous: '', historique: H(etat) });
const taches = [souhait('W-901', 1, 'en-cours', 'bravo'), souhait('W-902', 2, 'envoyee'), souhait('W-903', 3, 'finie', 'alpha'), souhait('W-904', 4, 'en-cours', 'vision'),
  souhait('W-905', 5, 'bloquee', 'india'), souhait('W-906', 6, 'recue', 'mark')];
// 70 tâches actives de bots et 70 finies : la carte doit montrer TOUTES les actives (avant : 60 dernières tâches, tous états mêlés)
const ACT = ['en-cours', 'recue', 'bloquee'];
for (let k = 0; k < 70; k++) taches.push({ id: 'Tact' + String(k).padStart(6, '0'), projet: 'grok-engine', titre: 'Active ' + k, demandeur: 'steve', destinataire: 'alpha', etat: ACT[k % 3], source: 'babillard', cree: '2026-11-21T10:00:00.000Z', maj: '2026-11-21T10:' + String(k % 60).padStart(2, '0') + ':00.000Z' });
for (let k = 0; k < 70; k++) taches.push({ id: 'Tfin' + String(k).padStart(6, '0'), projet: 'grok-engine', titre: 'Finie ' + k, demandeur: 'steve', destinataire: 'assistant', etat: k < 50 ? 'finie' : k < 60 ? 'validee' : 'jetee', source: 'babillard', cree: '2026-11-22T00:00:00.000Z', fin: '2026-11-22T00:' + String(k % 60).padStart(2, '0') + ':00.000Z' });
T.importer({ documents: [{ doc: 'utl', chemin: 'Jeux/essai/WISHLIST.md', projets: ['utl'], gabarit: '# Essai\n', empreinte: 'x' }], taches });
T.fermer();
// paliers.json d'essai : W-950 n'existe que sur le palier (pas dans taches.db).
fs.writeFileSync(path.join(PRO, 'paliers.json'), JSON.stringify({ projet: 'essai', paliers: [{ id: 'U1', nom: 'Essai', statut: 'jaune', taches: [
  { id: 'W-950', titre: 'Sans tâche', statut: 'en_cours', responsable: 'Kilo' }, { id: 'W-901', titre: 'En cours dans la base', statut: 'a_faire', responsable: 'Alpha' },
  { id: 'W-903', titre: 'Finie', statut: 'fait', responsable: 'Alpha' }, { id: 'W-904', titre: 'En cours (Vision)', statut: 'a_faire', responsable: 'Alpha' }] }] }));
const D = require('./liste.js');

// ---------- 1. Carte « Tâches des bots » ----------
let c = D.tachesCarte(); T.fermer();
const etats = c.liste.reduce((m, t) => (m[t.etat_base] = (m[t.etat_base] || 0) + 1, m), {});
assert.strictEqual(etats['en-cours'], 24 + 2, 'en cours : 24 tâches de bots + W-901, W-904'); assert.strictEqual(etats.recue, 23 + 1); assert.strictEqual(etats.bloquee, 23 + 1);
assert.strictEqual(etats.finie, 40, 'les finies sont limitées aux 40 plus récentes'); assert.ok(!etats.validee && !etats.jetee && !etats.envoyee);
assert.deepStrictEqual(c.resume, { actives: 74, finies: 51, validees: 10, jetees: 10 });
assert.strictEqual(c.liste.find(t => t.etat_base === 'finie').id, 'Tfin000049', 'la finie la plus récente d\'abord');
cas('carte : les 74 tâches actives de la base (pas 60), 40 finies récentes, terminées résumées (51 finies, 10 validées, 10 jetées)');

// ---------- 2. Lignes de la wishlist ----------
const lignes = () => { const W = D.wishlist(); T.fermer(); return Object.fromEntries(W.sections.flatMap(s => s.items).map(i => [i.id, i])); };
let L = lignes();
assert.deepStrictEqual([L['W-901'].statut, L['W-901'].bot, L['W-901'].tache], ['cours', 'bravo', 'W-901']);
assert.deepStrictEqual([L['W-904'].statut, L['W-904'].bot], ['cours', 'vision']);
assert.deepStrictEqual([L['W-905'].statut, L['W-905'].bot], ['cours', 'india'], 'bloquée = en cours');
assert.deepStrictEqual([L['W-906'].statut, L['W-906'].bot], ['afaire', ''], 'reçue : pas encore en cours');
assert.deepStrictEqual([L['W-903'].statut, L['W-903'].bot, L['W-903'].fait], ['fait', '', true]);
assert.ok(!L['W-950'], 'une tâche absente de la base n\'apparaît plus sur la carte');
assert.ok(!('responsable' in L['W-901']), 'le responsable de paliers.json n\'est plus donné');
cas('wishlist : statut et bot de la base (clé de souhait) ; hors base = hors carte');
T.changer('W-901', 'finir', 'bravo', 'fait'); T.fermer();
L = lignes(); assert.deepStrictEqual([L['W-901'].statut, L['W-901'].bot], ['fait', '']);
cas('la base change (W-901 finie) : la ligne suit tout de suite');

// ---------- 3. Palier ----------
const P = D.paliersVue(); T.fermer();
const tp = Object.fromEntries(P.paliers[0].taches.map(t => [t.id, t]));
assert.strictEqual(tp['W-950'].bot_base, '', 'palier « en cours » sans tâche : aucun bot'); assert.strictEqual(tp['W-950'].statut, 'en_cours', 'la progression du palier reste');
assert.strictEqual(tp['W-901'].bot_base, '', 'W-901 finie dans la base : plus de bot'); assert.strictEqual(tp['W-903'].bot_base, '');
assert.deepStrictEqual([tp['W-904'].bot_base, tp['W-904'].etat_base], ['vision', 'en-cours'], 'le bot vient de la base, pas du responsable « Alpha »');
cas('palier : progression d\'UTL gardée ; un bot n\'apparaît que si la base a la tâche en cours (Kilo « responsable » ignoré)');

// ---------- Fichiers réels intacts ----------
assert.deepStrictEqual(VRAIS.map(empreinte), avant, 'un vrai fichier a changé');
cas('vrais taches.db, taches-export.json, paliers.json (et WISHLIST.md s\'il est encore là) : intacts');
console.log(ok + ' cas ok');
T.fermer(); try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : fichier encore ouvert */ }