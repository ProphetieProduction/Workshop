// Test de la preuve de « finir » : un commit local fait depuis l'ouverture de la passe, dont le message cite l'id de la tâche.
// Une tâche marquée sans code finit sans commit. La vérification, si elle passe, fait valider la tâche par la base.
// --sans-commit et --pas-a-moi sont refusés. Base ET dépôts git TEMPORAIRES (hors de Grok_Engine) : aucun vrai dépôt n'est touché.
//   node Workshop/Core/test-finir-commit.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'finir-commit-'));
const DEPOT = path.join(DIR, 'depot'), AUTRE = path.join(DIR, 'sans-git');
fs.mkdirSync(DEPOT); fs.mkdirSync(AUTRE);
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'export.json'), GROK_TACHES_SANS_MD: '1', GROK_DONNEES: DIR,
  GROK_TACHES_GIT: '1', GROK_DEPOTS: JSON.stringify({ 'grok-engine': DEPOT, utl: AUTRE }) });
const T = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : chaque bot nommé ici tient un rôle unique specialiste:<nom>,
// et « destinataire: '<nom>' » est traduit en ce rôle à l'ajout (base temporaire).
for (const b of ['alpha', 'bravo', 'foxtrot']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
require('./genie.js').ecrireBot('chef', { role: 'charge:grok-engine' });
const git = (...a) => execFileSync('git', ['-C', DEPOT, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', ...a], { encoding: 'utf8', windowsHide: true });
git('init', '-q'); fs.writeFileSync(path.join(DEPOT, 'a.txt'), '1'); git('add', '.'); git('commit', '-q', '-m', 'avant la passe');
const dodo = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const nouvelle = (titre, o) => T.ajouter(Object.assign({ projet: 'grok-engine', titre, demandeur: 'steve', destinataire: 'alpha', source: 'chat' }, o || {}));
const run = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'genie.js'), ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };
let n = 0; const commit = (id) => { fs.writeFileSync(path.join(DEPOT, 'a.txt'), String(++n + 1)); git('add', '.'); git('commit', '-q', '-m', 'travail' + (id ? ' ' + id : '')); };

cas('livraison de deux bots dans le même dépôt, index partagé et chemins exacts', () => {
  git('config','user.name','Essai'); git('config','user.email','essai@example.com');
  const a=nouvelle('Travail ciblé alpha'), b=nouvelle('Autre travail bravo',{destinataire:'bravo'});
  T.changer(a.id,'prendre','alpha'); T.changer(b.id,'prendre','bravo');
  fs.writeFileSync(path.join(DEPOT,'bravo.txt'),'B');
  git('add','bravo.txt');
  const f='alpha [1].txt';
  fs.writeFileSync(path.join(DEPOT,f),'A');
  for (const invalid of ['.', '../x', '*', '']) assert.notStrictEqual(run('finir',a.id,'alpha','--',invalid).code,0);
  assert.notStrictEqual(run('finir',a.id,'--qui','bravo','alpha','--',f).code,0);
  const first=run('finir',a.id,'premier','--',f);
  assert.strictEqual(first.code,0,first.err);
  assert.strictEqual(git('show','--format=','--name-only','HEAD').trim(),f);
  assert.strictEqual(git('diff','--cached','--name-only').trim(),'bravo.txt');
  const second=run('finir',b.id,'second','--','bravo.txt');
  assert.strictEqual(second.code,0,second.err);
  assert.strictEqual(git('show','--format=','--name-only','HEAD').trim(),'bravo.txt');
  assert.strictEqual(git('status','--porcelain'),'');
});
cas('aucun commit depuis la passe (le seul commit date d\'avant) : finir refusé (code 4), message clair, tâche et passe intactes', () => {
  const t = nouvelle('Tâche de code A'); dodo(1200); T.changer(t.id, 'prendre', 'alpha');
  const e = code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4);
  assert.match(e.message, /ne cite/); assert.match(e.message, /jamais de push/); assert.doesNotMatch(e.message, /--sans-commit/);
  assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours'); assert.strictEqual(T.passesVivantes().alpha.length, 1);
  const r = run('finir', t.id, '--qui', 'alpha', 'fait'); assert.strictEqual(r.code, 4); assert.match(r.err, /ne cite/);
  commit();
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4); // un commit qui ne cite pas l'id ne compte pas
  commit(t.id);
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
});
cas('une tâche marquée sans code par le propriétaire finit sans commit ; un bot ne peut pas se l\'accorder', () => {
  const t = nouvelle('Décision sans code', { preuve: T.lirePreuve({ 'sans-code': 'oui' }) }); T.changer(t.id, 'prendre', 'alpha');
  const v = T.changer(t.id, 'finir', 'alpha', 'Décision de rangement, pas de code');
  assert.strictEqual(v.etat, 'finie');
  assert.match(T.voir(t.id).historique.slice(-1)[0].note, /Décision de rangement/);
  code(() => T.changer(v.id, 'valider', 'genie'), 4); // valider à la main reste au propriétaire
});
cas('Steve et le Workshop ne sont pas concernés ; le chargé du projet l\'est', () => {
  const t = nouvelle('Tâche du chargé', { destinataire: 'chef' }); dodo(1200); T.changer(t.id, 'prendre', 'chef');
  code(() => T.changer(t.id, 'finir', 'chef', 'fait'), 4);
  const s = nouvelle('Finie par le Workshop'); assert.strictEqual(T.changer(s.id, 'finir', 'atelier', 'ok').etat, 'finie');
  const g = nouvelle('Finie par Steve'); assert.strictEqual(T.changer(g.id, 'finir', 'steve', 'ok').etat, 'finie');
  commit(t.id); assert.strictEqual(T.changer(t.id, 'finir', 'chef', 'fait').etat, 'finie');
});
cas('projet sans dépôt git connu ou dossier sans .git : rien à vérifier ; projet connu absent de GROK_DEPOTS aussi', () => {
  const u = nouvelle('Tâche utl (dossier sans .git)', { projet: 'utl' }); T.changer(u.id, 'prendre', 'alpha'); assert.strictEqual(T.changer(u.id, 'finir', 'alpha', 'ok').etat, 'finie');
  const z = nouvelle('Projet sans dépôt', { projet: 'essai' }); T.changer(z.id, 'prendre', 'alpha'); assert.strictEqual(T.changer(z.id, 'finir', 'alpha', 'ok').etat, 'finie');
});
cas('un commit entre la passe et le finir suffit ; un commit d\'une passe précédente ne compte pas (nouvelle passe après liberer)', () => {
  const t = nouvelle('Reprise'); T.changer(t.id, 'prendre', 'alpha'); commit(t.id); dodo(1200);
  T.changer(t.id, 'liberer', 'alpha'); T.changer(t.id, 'prendre', 'alpha');
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4);
  commit(t.id); assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
});
cas('une tâche jamais prise (ni passe ni prendre) : le départ est sa création', () => {
  dodo(1200); const t = nouvelle('Jamais prise');
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4);
  commit(t.id); assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
});
cas('un commit sur une autre branche compte, s\'il cite l\'id', () => {
  const t = nouvelle('Code sur branche'); dodo(1200); T.changer(t.id, 'prendre', 'alpha');
  git('checkout', '-q', '-b', 'grok-build-A'); commit(t.id); git('checkout', '-q', '-');
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait sur grok-build-A').etat, 'finie');
});
cas('un fichier modifié et non commité ne bloque plus : la preuve est le commit qui cite l\'id', () => {
  const t = nouvelle('Asset laissé'); dodo(1200); T.changer(t.id, 'prendre', 'alpha');
  commit(t.id); fs.writeFileSync(path.join(DEPOT, 'asset.glb'), 'x');
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
  assert.doesNotMatch(T.voir(t.id).historique.slice(-1)[0].note, /pas-a-moi|asset\.glb/);
  git('add', '.'); git('commit', '-q', '-m', 'asset');
});
cas('audit 4 déc. : un fichier non commité plus vieux que la passe ne compte pas (travail d\'un autre, d\'avant)', () => {
  fs.writeFileSync(path.join(DEPOT, 'vieux.txt'), 'x'); dodo(1200);
  const t = nouvelle('Après le vieux fichier'); T.changer(t.id, 'prendre', 'alpha');
  fs.writeFileSync(path.join(DEPOT, 'a.txt'), String(++n + 1)); git('add', 'a.txt'); git('commit', '-q', '-m', 'travail ' + t.id);
  fs.utimesSync(path.join(DEPOT, 'vieux.txt'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
  fs.unlinkSync(path.join(DEPOT, 'vieux.txt'));
});
// Gardes (verif-gardes.js, audit JAP-53 lot 1). Le faux secret est construit à l'exécution (ce fichier passe le contrôle).
const ecrireD = (p, t) => { fs.mkdirSync(path.dirname(path.join(DEPOT, p)), { recursive: true }); fs.writeFileSync(path.join(DEPOT, p), t); };
const commitTout = m => { git('add', '-A'); git('commit', '-q', '-m', m); };
cas('gardes : un secret ajouté bloque finir (code 4), sans issue (ni --pas-a-moi, ni --go-steve) et sans être affiché ; retiré du commit, ça passe', () => {
  const secret = 'xa' + 'i-' + 'Ab3k9Z'.repeat(5);
  const t = nouvelle('Code avec clé'); dodo(1200); T.changer(t.id, 'prendre', 'alpha');
  ecrireD('outil.js', 'const cle = "' + secret + '";\n'); commitTout('outil ' + t.id);
  const e = code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4); assert.match(e.message, /secret : outil\.js/); assert.match(e.message, /Aucune issue/); assert.ok(!e.message.includes(secret.slice(4)));
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait', { pasAMoi: true, goSteve: 'go' }), 2);
  const r = run('finir', t.id, '--qui', 'alpha', '--pas-a-moi', 'fait'); assert.strictEqual(r.code, 2); assert.ok(!r.err.includes(secret.slice(4)));
  assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
  git('reset', '-q', '--hard', 'HEAD~1'); ecrireD('outil.js', 'const cle = lireCle(); // Grok_Engine/.keys\n'); commitTout('outil sans clé ' + t.id);
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'fait').etat, 'finie');
});
cas('gardes : un fichier de noyau/langue/ touché bloque finir ; --go-steve sans note = code 2 ; --go-steve "pourquoi" passe et reste dans l\'historique', () => {
  const t = nouvelle('Retouche des langues', { destinataire: 'foxtrot' }); dodo(1200); T.changer(t.id, 'prendre', 'foxtrot');
  ecrireD('Workshop/Core/langue/fr.json', '{}\n'); commitTout('langue ' + t.id);
  const e = code(() => T.changer(t.id, 'finir', 'foxtrot', 'fait'), 4); assert.match(e.message, /chemin protégé : Workshop\/Core\/langue\/fr\.json/); assert.match(e.message, /--go-steve "pourquoi"/);
  assert.strictEqual(run('finir', t.id, '--qui', 'foxtrot', 'fait', '--go-steve').code, 2);
  assert.strictEqual(run('finir', t.id, '--qui', 'foxtrot', '--go-steve', '', 'fait').code, 2);
  code(() => T.changer(t.id, 'finir', 'foxtrot', 'fait', { goSteve: '  ' }), 2);
  assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
  const r = run('finir', t.id, '--qui', 'foxtrot', '--go-steve', 'Steve a validé l\'entrée le 4 déc.', 'fait'); assert.strictEqual(r.code, 0, r.err);
  const v = T.voir(t.id); assert.strictEqual(v.tache.etat, 'finie'); assert.match(v.historique.slice(-1)[0].note, /\[--go-steve : Steve a validé l'entrée le 4 déc\.\]/);
});
cas('gardes : un dossier Outils/<bot>/ créé bloque finir, sans échappatoire ; retiré du commit, un finir passe', () => {
  const t = nouvelle('Script d\'Alpha'); dodo(1200); T.changer(t.id, 'prendre', 'alpha');
  ecrireD('Outils/Alpha/script.js', '1\n'); commitTout('script ' + t.id);
  const e = code(() => T.changer(t.id, 'finir', 'alpha', 'fait'), 4); assert.match(e.message, /chemin interdit : Outils\/Alpha\/script\.js/); assert.doesNotMatch(e.message, /--pas-a-moi/);
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait', { goSteve: 'go' }), 4);
  code(() => T.changer(t.id, 'finir', 'alpha', 'fait', { pasAMoi: true }), 2);
  git('reset', '-q', '--hard', 'HEAD~1');
  ecrireD('Workshop/Core/outil.js', '1\n'); ecrireD('doc.md', 'Ne pas définir ' + 'XAI' + '_API_KEY.\n'); commitTout('travail ' + t.id);
  const ok2 = run('finir', t.id, '--qui', 'alpha', 'fait'); assert.strictEqual(ok2.code, 0, ok2.err);
  assert.doesNotMatch(T.voir(t.id).historique.slice(-1)[0].note, /go-steve|pas-a-moi/);
});
cas('gardes, deux bots en parallèle : finir d\'Alpha passe malgré le secret commité par Bravo (id de sa tâche) ; finir de Bravo est refusé pour son propre secret', () => {
  const secret = 'xa' + 'i-' + 'Ab3k9Z'.repeat(5), webhook = 'https://discord' + '.com/api/web' + 'hooks/' + '123456789012/' + 'Ab3k9Z'.repeat(4);
  const tA = nouvelle('Code d\'Alpha en parallèle'), tB = nouvelle('Code de Bravo en parallèle', { destinataire: 'bravo' });
  dodo(1200); T.changer(tA.id, 'prendre', 'alpha'); T.changer(tB.id, 'prendre', 'bravo');
  ecrireD('outil-b.js', 'const cle = "' + secret + '";\n'); commitTout('Outil de Bravo (' + tB.id + ')');
  ecrireD('outil-a.js', '1\n'); commitTout('Outil d\'Alpha (' + tA.id + ')');
  ecrireD('divers.md', 'x\n'); commitTout('divers, sans id');
  assert.strictEqual(T.changer(tA.id, 'finir', 'alpha', 'fait').etat, 'finie');
  assert.match(T.voir(tA.id).historique.slice(-1)[0].note, /\[gardes : 1 commit\(s\) non attribuable\(s\), non vérifié\(s\)\]/);
  const e = code(() => T.changer(tB.id, 'finir', 'bravo', 'fait'), 4);
  assert.match(e.message, /secret : outil-b\.js/); assert.match(e.message, /Aucune issue/); assert.match(e.message, new RegExp('cite l\'id de ta tâche \\(' + tB.id + '\\)')); assert.ok(!e.message.includes(secret.slice(4)));
  code(() => T.changer(tB.id, 'finir', 'bravo', 'fait', { pasAMoi: true }), 2);
  assert.strictEqual(T.voir(tB.id).tache.etat, 'en-cours');
  // Fichier non commité avec un secret : il ne compte pas. La limite connue est qu'un fichier oublié n'est vu que si la vérification le révèle.
  const tA2 = nouvelle('Suite d\'Alpha'); dodo(1200); T.changer(tA2.id, 'prendre', 'alpha');
  ecrireD('outil-a.js', '2\n'); commitTout('Suite (' + tA2.id + ')'); ecrireD('brouillon.md', 'Webhook : ' + webhook + '\n');
  assert.strictEqual(T.changer(tA2.id, 'finir', 'alpha', 'fait').etat, 'finie');
  assert.doesNotMatch(T.voir(tA2.id).historique.slice(-1)[0].note, /secret|pas-a-moi/);
  fs.unlinkSync(path.join(DEPOT, 'brouillon.md')); T.changer(tB.id, 'liberer', 'bravo');
});
cas('commit qui cite l\'id et vérification réussie : la base valide ; vérification échouée : la tâche reste en cours et la sortie est notée ; les deux drapeaux sont refusés', () => {
  const node = '"' + process.execPath + '"';
  fs.writeFileSync(path.join(DEPOT, 'verif-ok.js'), 'process.exit(0)\n');
  fs.writeFileSync(path.join(DEPOT, 'verif-non.js'), 'console.log("BOOM-SORTIE"); process.exit(1)\n');
  const okT = nouvelle('Prouvée', { preuve: T.lirePreuve({ verifier: node + ' verif-ok.js' }) });
  dodo(1200); T.changer(okT.id, 'prendre', 'alpha'); commit(okT.id);
  const f = T.changer(okT.id, 'finir', 'alpha', 'fait');
  assert.strictEqual(f.etat, 'validee');
  const h = T.voir(okT.id).historique;
  assert.strictEqual(h[h.length - 1].qui, 'genie'); assert.strictEqual(h[h.length - 1].action, 'prouver'); assert.strictEqual(h[h.length - 1].de_etat, 'finie');
  assert.match(h[h.length - 2].note, /vérification réussie/);
  const non = nouvelle('Rate', { preuve: T.lirePreuve({ verifier: node + ' verif-non.js' }) });
  dodo(1200); T.changer(non.id, 'prendre', 'alpha'); commit(non.id);
  const e = code(() => T.changer(non.id, 'finir', 'alpha', 'fait'), 4);
  assert.match(e.message, /BOOM-SORTIE/); assert.strictEqual(T.voir(non.id).tache.etat, 'en-cours');
  assert.strictEqual(T.voir(non.id).historique.slice(-1)[0].action, 'verification'); assert.match(T.voir(non.id).historique.slice(-1)[0].note, /BOOM-SORTIE/);
  T.changer(non.id, 'liberer', 'alpha');
  const d = nouvelle('Drapeaux'); dodo(1200); T.changer(d.id, 'prendre', 'alpha'); commit(d.id);
  code(() => T.changer(d.id, 'finir', 'alpha', 'fait', { sansCommit: true }), 2);
  code(() => T.changer(d.id, 'finir', 'alpha', 'fait', { pasAMoi: true }), 2);
  assert.strictEqual(run('finir', d.id, '--qui', 'alpha', '--sans-commit', 'x').code, 2);
  assert.strictEqual(run('finir', d.id, '--qui', 'alpha', '--pas-a-moi', 'fait').code, 2);
  assert.strictEqual(T.voir(d.id).tache.etat, 'en-cours');
  T.changer(d.id, 'liberer', 'alpha');
  fs.rmSync(path.join(DEPOT, 'verif-ok.js'), { force: true }); fs.rmSync(path.join(DEPOT, 'verif-non.js'), { force: true });
});
cas('git qui échoue : refus clair (code 4), rien n\'est fini ; base d\'essai sans GROK_TACHES_GIT : aucune vérification', () => {
  const casse = path.join(DIR, 'casse'); fs.mkdirSync(path.join(casse, '.git'), { recursive: true });
  process.env.GROK_DEPOTS = JSON.stringify({ 'grok-engine': casse });
  const t = nouvelle('Dépôt cassé'); T.changer(t.id, 'prendre', 'alpha');
  const e = code(() => T.changer(t.id, 'finir', 'alpha', 'x'), 4); assert.match(e.message, /vérification git a échoué/);
  assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
  delete process.env.GROK_TACHES_GIT;
  assert.strictEqual(T.changer(t.id, 'finir', 'alpha', 'x').etat, 'finie');
});
T.fermer();
console.log('\n' + ok + ' cas, tous passés.');