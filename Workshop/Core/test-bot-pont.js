// bot.js -> taches.db, seule (les copies JSON des tâches et des prises ont été retirées au ménage du 22 nov. 2026). dossier de données temporaire (GROK_DONNEES) et base temporaire (GROK_TACHES_DB) dans %TEMP% :
// le vrai Outils/Workshop/donnees (taches.db) n'est jamais touché, et le test le vérifie ; aucun fichier JSON de tâches n'est écrit.
//   node Workshop/Core/test-bot-pont.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { spawnSync } = require('child_process');

const BOT = path.join(__dirname, 'bot.js');
const VRAI = require('./chemins.js').DONNEES_DEFAUT;
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vraiDb = fs.existsSync(path.join(VRAI, 'taches.db'));

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pont-taches-'));
const BAB = path.join(DIR, 'donnees');
const DB = path.join(DIR, 'taches.db');
fs.mkdirSync(BAB);
const env = Object.assign({}, process.env, { GROK_DONNEES: BAB, GROK_TACHES_DB: DB });
delete env.GROK_TACHES_EXPORT; delete env.GROK_TACHES_SANS_EXPORT;
const bot = (args, e) => { const r = spawnSync(process.execPath, [BOT, ...args], { env: e || env, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }; };
// Les tâches telles que la liste de tâches les rend (donnees.taches(), depuis la base) : plus de taches.json
const json = () => { const l = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(require(process.argv[1]).taches()))', path.join(__dirname, 'liste.js')], { env, encoding: 'utf8' }); assert.strictEqual(l.status, 0, l.stderr); return JSON.parse(l.stdout); };
const sansJson = () => assert.ok(!fs.existsSync(path.join(BAB, 'taches.json')), 'taches.json ne doit plus être écrit');

process.env.GROK_TACHES_DB = DB;
const T = require('./taches.js');
const voir = id => { const v = T.voir(id); T.fermer(); return v; };

// debut : même id dans les deux, en-cours, projet par défaut grok-engine
let r = bot(['debut', 'Charlie', 'Essai du pont']);
assert.strictEqual(r.code, 0, r.err); assert.strictEqual(r.err, '');
const id = r.out;
assert.match(id, /^T[0-9a-z]+$/);
assert.strictEqual(json().find(t => t.id === id).etat, 'en-cours');
let v = voir(id);
assert.deepStrictEqual([v.tache.projet, v.tache.titre, v.tache.source, v.tache.demandeur, v.tache.pris_par, v.tache.palier, v.tache.role, v.tache.etat],
  ['grok-engine', 'Essai du pont', 'babillard', 'charlie', 'charlie', 'ouvrier', null, 'en-cours']); // T-000760 : tenue par charlie, aucun nom dans l'adresse
// titre de 500 caractères : rien de coupé (titre court, texte entier en tête de details) ; note longue entière
{
  const long = ('Souhait urgent de Steve très long, avec des flèches dans le ciel et un point du monde à taper ').repeat(6).trim() + ' FIN';
  assert.ok(long.length >= 500);
  const rl = bot(['debut', 'Delta', long]); assert.strictEqual(rl.code, 0, rl.err);
  const vl = voir(rl.out).tache;
  assert.strictEqual(vl.details, long); assert.ok(vl.titre.length <= 160 && vl.titre.endsWith('…'), vl.titre);
  assert.strictEqual(json().find(t => t.id === rl.out).titre, vl.titre);
  const nl = 'note '.repeat(300).trim();
  assert.strictEqual(bot(['fini', rl.out, nl]).code, 0);
  assert.strictEqual(voir(rl.out).tache.note, nl); assert.strictEqual(json().find(t => t.id === rl.out).note, nl);
}
assert.deepStrictEqual(v.historique.map(h => h.action), ['ajouter', 'prendre']);

// bloque, reprend, fini : suivis dans la base, note gardée
assert.strictEqual(bot(['bloque', id, 'attend Alpha']).code, 0);
assert.strictEqual(voir(id).tache.etat, 'bloquee');
assert.strictEqual(bot(['reprend', id]).code, 0);
r = bot(['fini', id, 'pont testé']);
assert.strictEqual(r.code, 0); assert.strictEqual(r.err, '');
assert.strictEqual(json().find(t => t.id === id).etat, 'fini');
v = voir(id);
assert.deepStrictEqual([v.tache.etat, v.tache.note], ['finie', 'pont testé']);
assert.deepStrictEqual(v.historique.map(h => h.action), ['ajouter', 'prendre', 'bloquer', 'prendre', 'finir']);
assert.ok(fs.existsSync(path.join(DIR, 'taches-export.json')));

// --projet
r = bot(['debut', 'Alpha', 'Pour UTL', '--projet', 'utl']);
assert.strictEqual(r.code, 0, r.err);
assert.strictEqual(voir(r.out).tache.projet, 'utl');
assert.strictEqual(json().find(t => t.id === r.out).titre, 'Pour UTL'); // --projet ne déborde pas dans le titre
assert.strictEqual(bot(['fini', r.out]).code, 0); // une passe vivante à la fois par bot (taches.js, 27 nov. 2026) : Alpha ferme celle-ci

// Une finie reste à Steve : reprend est REFUSÉ par la base
sansJson();
r = bot(['reprend', id]);
assert.strictEqual(r.code, 1); assert.match(r.err, /^Erreur : taches\.db : .*depuis « finie »/);
assert.strictEqual(voir(id).tache.etat, 'finie');

// reprend sur une tâche déjà en cours : rien à changer, code 0 (la note devient une sous-ligne d'historique)
r = bot(['debut', 'Vision', 'Déjà en cours']); const idV = r.out;
r = bot(['reprend', idV, 'je continue']); assert.strictEqual(r.code, 0, r.err);
assert.deepStrictEqual(voir(idV).historique.map(h => h.action), ['ajouter', 'prendre', 'noter']);

// Base en panne (le chemin est un dossier) : erreur claire, code 1, rien écrit nulle part
const panne = Object.assign({}, env, { GROK_TACHES_DB: DIR });
r = bot(['debut', 'Delta', 'Base en panne'], panne);
assert.strictEqual(r.code, 1); assert.strictEqual(r.out, ''); assert.match(r.err, /^Erreur : taches\.db/);
r = bot(['fini', idV, 'quand même'], panne);
assert.strictEqual(r.code, 1); assert.match(r.err, /^Erreur : taches\.db/);
sansJson();
// Tâche absente de la base : refus clair, code 1
r = bot(['fini', 'Tabsentedelabase']);
assert.strictEqual(r.code, 1); assert.match(r.err, /introuvable/);

// Lecture : D.taches() vient de la base (une tâche ajoutée par la CLI du noyau y figure)
// Alpha tient un rôle unique (T-000760) : « destinataire: 'alpha' » est traduit en ce rôle (aucun nom stocké).
require('./genie.js').ecrireBot('alpha', { role: 'specialiste:alpha' });
const tCli = T.ajouter({ projet: 'utl', titre: 'Venue de la CLI', demandeur: 'assistant', destinataire: 'alpha', source: 'chat' }); T.changer(tCli.id, 'prendre', 'alpha'); T.fermer();
const lecture = spawnSync(process.execPath, ['-e', "const D=require(process.argv[1]);const l=D.taches();console.log(JSON.stringify(l.map(t=>[t.id,t.bot,t.etat])))", path.join(__dirname, 'liste.js')], { env, encoding: 'utf8' });
assert.strictEqual(lecture.status, 0, lecture.stderr);
const L = JSON.parse(lecture.stdout);
assert.ok(L.some(x => x[0] === tCli.id && x[1] === 'alpha' && x[2] === 'en-cours'), 'tâche de la CLI absente : ' + lecture.stdout);
assert.ok(L.some(x => x[0] === id && x[2] === 'fini'));
sansJson();
T.changer(tCli.id, 'liberer', 'alpha'); T.fermer(); // une passe vivante à la fois par bot (27 nov. 2026) : Alpha rend celle-ci avant de prendre tW

// prendre / liberer : la base seule (en-cours / retour à faire) ; un bot ne prend que SES tâches ; aucun prises.json écrit
const PROPH = path.join(DIR, 'prophetie'); fs.mkdirSync(PROPH);
const envP = Object.assign({}, env, { GROK_PALIERS: PROPH });
const prises = () => { assert.ok(!fs.existsSync(path.join(PROPH, 'prises.json')), 'prises.json ne doit plus être écrit'); const t = voir(tW.id).tache; return t.etat === 'en-cours' ? [{ id: t.id, bot: t.pris_par }] : []; };
const tW = T.ajouter({ projet: 'utl', titre: 'Souhait à prendre', demandeur: 'steve', destinataire: 'alpha', source: 'chat' }); T.fermer();
r = bot(['prendre', 'bravo', tW.id], envP);
assert.strictEqual(r.code, 1); assert.match(r.err, /est pour specialiste:alpha : bravo \(ouvrier\) ne la reçoit pas/); assert.deepStrictEqual(prises(), []);
r = bot(['prendre', 'alpha', tW.id], envP);
assert.strictEqual(r.code, 0, r.err); assert.strictEqual(voir(tW.id).tache.etat, 'en-cours');
assert.deepStrictEqual(prises().map(p => [p.id, p.bot]), [[tW.id, 'alpha']]);
r = bot(['prendre', 'alpha', tW.id], envP); assert.strictEqual(r.code, 0, r.err); assert.strictEqual(prises().length, 1); // déjà à lui
r = bot(['liberer', 'alpha', tW.id], envP);
assert.strictEqual(r.code, 0, r.err); assert.strictEqual(voir(tW.id).tache.etat, 'envoyee'); assert.deepStrictEqual(prises(), []);
r = bot(['liberer', 'alpha', tW.id], envP); assert.strictEqual(r.code, 1); assert.match(r.err, /aucune prise/);
r = bot(['prendre', 'alpha', id], envP); assert.strictEqual(r.code, 1); assert.match(r.err, /déjà faite/); // finie
r = bot(['prendre', 'alpha', tW.id], Object.assign({}, envP, { GROK_TACHES_DB: DIR })); // base en panne
assert.strictEqual(r.code, 1); assert.match(r.err, /^Erreur : taches\.db/); assert.deepStrictEqual(prises(), []);

// Les erreurs de bot.js restent les mêmes
assert.strictEqual(bot(['fini', 'Tinconnu']).code, 1);
assert.strictEqual(bot(['bidule']).code, 2);

T.fermer();
assert.strictEqual(fs.existsSync(path.join(VRAI, 'taches.db')), vraiDb, 'le vrai taches.db a été créé');
fs.rmSync(DIR, { recursive: true, force: true });
console.log('test-pont-taches : OK');
