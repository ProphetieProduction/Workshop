// Test de verif-gardes.js (audit des instructions JAP-53, lots 1 et 2) : secrets, chemins protégés, chemins interdits (dont les MD de règles), licence du son.
// Dépôts git TEMPORAIRES (hors de Grok_Engine) : aucun vrai dépôt n'est touché. Les faux secrets sont construits à l'exécution :
// ce fichier passe lui-même le contrôle des secrets (dernier cas).
//   node Workshop/Core/test-verif-gardes.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync, spawnSync } = require('child_process');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'verif-gardes-'));
// Noms des bots : table bots d'une base TEMPORAIRE (GROK_TACHES_DB), jamais la vraie taches.db (T-000760).
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1' });
for (const b of ['alpha', 'kilo', 'bravo', 'delta']) require('./genie.js').ecrireBot(b, {});
require('./taches.js').fermer();
const G = require('./verif-gardes.js');

const AVANT = new Date(Date.now() - 3600e3), DEPUIS = Date.now() - 600e3; // la passe s'est ouverte il y a 10 min ; « avant » = il y a 1 h
let nd = 0;
function depot(avant) {
  const d = path.join(DIR, 'd' + (++nd)); fs.mkdirSync(d);
  git(d, 'init', '-q');
  ecrire(d, 'LISEZMOI.md', 'départ\n');
  for (const [p, t] of Object.entries(avant || {})) ecrire(d, p, t);
  for (const f of execFileSync('git', ['-C', d, 'ls-files', '-o', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)) fs.utimesSync(path.join(d, f), AVANT, AVANT);
  git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', 'avant la passe', { date: AVANT });
  return d;
}
function git(d, ...a) {
  const o = typeof a[a.length - 1] === 'object' ? a.pop() : {};
  const env = Object.assign({}, process.env, o.date ? { GIT_AUTHOR_DATE: o.date.toISOString(), GIT_COMMITTER_DATE: o.date.toISOString() } : {});
  return execFileSync('git', ['-C', d, '-c', 'user.name=Essai', '-c', 'user.email=essai@example.com', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, env });
}
function ecrire(d, p, t) { fs.mkdirSync(path.dirname(path.join(d, p)), { recursive: true }); fs.writeFileSync(path.join(d, p), t); }
const commit = (d, m) => { git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', m || 'travail'); };
const verifier = (d, o) => G.verifier(d, DEPUIS, o || { qui: 'alpha' });
const regles = (P, r) => P.filter(p => p.regle === r);
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };

// Faux secrets (concaténés : aucune de ces chaînes n'existe telle quelle dans ce fichier).
const al = n => 'Ab3' + 'k9Z'.repeat(n);
const F = {
  xai: 'xa' + 'i-' + al(8), sk: 's' + 'k-proj-' + al(8), msy: 'ms' + 'y_' + al(8), ghp: 'gh' + 'p_' + al(8), pat: 'github' + '_pat_' + al(8),
  aws: 'AK' + 'IA' + 'ABCDEFGH23456789', privee: '-----' + 'BEGIN RSA ' + 'PRIVATE KEY-----',
  discord: 'https://discord' + '.com/api/web' + 'hooks/' + '123456789012/' + al(10), slack: 'https://hooks.slack' + '.com/serv' + 'ices/' + 'T0123ABC/B0456DEF/' + al(6),
};
const NOM = 'XAI' + '_API_KEY';

cas('secret : chaque forme de clé, de webhook et de définition de la variable xAI est reconnue', () => {
  for (const [k, s] of Object.entries(F)) assert.ok(G.secretsDansLigne('const v = "' + s + '";').length, k);
  for (const l of [NOM + '=' + 'abc123', 'export ' + NOM + '="abc123"', 'set ' + NOM + '=abc123', '$env:' + NOM + ' = "abc123"', 'process.env.' + NOM + ' = cle;', 'setx ' + NOM + ' abc123', '"' + NOM + '": "abc123"'])
    assert.ok(G.secretsDansLigne(l).length, l);
});
cas('secret : une mention du nom sans valeur, un gabarit, une valeur vide ou un mot en kebab-case passent', () => {
  for (const l of ['Ne pas définir `' + NOM + '`, qui facturerait des crédits API.', 'if (process.env.' + NOM + ' == null) x();', 'const k = process.env.' + NOM + ';',
    NOM + '=<ta-cle>', NOM + '=...', '$env:' + NOM + ' = $null', 'process.env.' + NOM + " = '';", 'delete process.env.' + NOM + ';',
    'xa' + 'i-' + 'x'.repeat(24), 's' + 'k-' + 'xxxx'.repeat(6), 'xa' + 'i-<ta-clé-de-vingt-caracteres>', 'class="s' + 'k-desk-top-menu-item-hover-state"',
    'https://discord' + '.com/api/web' + 'hooks/<id>/<jeton>', 'https://discord' + '.com/api/web' + 'hooks/123/...'])
    assert.deepStrictEqual(G.secretsDansLigne(l), [], l);
});
cas('secret : une ligne ajoutée dans un commit depuis la passe est refusée, sans que le secret soit affiché', () => {
  const d = depot(); ecrire(d, 'Outils/x.js', 'const a = 1;\nconst k = "' + F.xai + '";\n'); commit(d);
  const P = verifier(d); assert.strictEqual(regles(P, 'secret').length, 1); assert.strictEqual(P[0].fichier, 'Outils/x.js');
  assert.ok(!JSON.stringify(P).includes(F.xai.slice(4)), 'le secret ne doit jamais être affiché');
});
cas('secret : fichier nouveau non commité (récent) refusé ; ligne modifiée non commitée refusée ; webhook dans un .md aussi', () => {
  const d = depot({ 'cfg.json': '{\n "a": 1\n}\n' });
  ecrire(d, 'notes.md', 'Webhook : ' + F.discord + '\n'); ecrire(d, 'cfg.json', '{\n "a": 1,\n "cle": "' + F.ghp + '"\n}\n');
  assert.deepStrictEqual(regles(verifier(d), 'secret').map(p => p.fichier).sort(), ['cfg.json', 'notes.md']);
});
cas('secret : ce qui existait avant n\'est pas signalé (commit d\'avant, ligne voisine ajoutée, vieux fichier non commité) ; .keys/ ignoré', () => {
  const d = depot({ 'vieux.js': 'const k = "' + F.sk + '";\n' });
  ecrire(d, 'vieux.js', 'const k = "' + F.sk + '";\nconst b = 2;\n'); commit(d);
  ecrire(d, '.keys/xai.txt', F.xai + '\n'); commit(d, 'clé locale');
  ecrire(d, 'doc.md', 'Ne pas définir ' + NOM + ' (forfait).\n'); commit(d);
  ecrire(d, 'oublie.txt', F.aws + '\n'); fs.utimesSync(path.join(d, 'oublie.txt'), AVANT, AVANT); // non commité, d'avant la passe
  assert.deepStrictEqual(regles(verifier(d), 'secret'), []);
});
cas('protégé : noyau/langue/ et Tools/Catalogue/TriCatalogue/ = go de Steve seulement (même pour le responsable des paliers)', () => {
  const d = depot({ 'Tools/Catalogue/TriCatalogue/tri.js': '1\n' });
  ecrire(d, 'Workshop/Core/langue/fr.json', '{}\n'); ecrire(d, 'Tools/Catalogue/TriCatalogue/tri.js', '2\n'); commit(d);
  assert.strictEqual(regles(verifier(d, { qui: 'delta' }), 'protege').length, 2);
  assert.deepStrictEqual(verifier(d, { qui: 'alpha', goSteve: 'go' }), []);
});
cas('protégé : ce qui a été touché avant la passe n\'est pas signalé ; Steve et le Workshop ne sont pas concernés', () => {
  const d = depot({ 'Workshop/Core/langue/fr.json': 'a\n' });
  ecrire(d, 'Autre.md', 'x\n'); commit(d);
  assert.deepStrictEqual(verifier(d), []);
  ecrire(d, 'Workshop/Core/langue/fr.json', 'b\n'); commit(d);
  assert.strictEqual(verifier(d).length, 1); assert.deepStrictEqual(verifier(d, { qui: 'steve' }), []); assert.deepStrictEqual(verifier(d, { qui: 'atelier' }), []);
});
cas('interdit : Tools/, workshop/ (sans casse), Outils/<bot>/ (sans casse ni accents, alias compris) ; renommé vers Tools/ aussi', () => {
  const d = depot({ 'a.js': '1\n' });
  for (const p of ['Tools/x.js', 'workshop/y.md', 'Outils/Alpha/z.js', 'Outils/KILO/t.js', 'Outils/Bravó/c.md', 'Outils/Delta/p.md']) ecrire(d, p, '1\n');
  git(d, 'add', '-A'); git(d, 'mv', 'a.js', 'TOOLS/a.js'); commit(d);
  assert.deepStrictEqual(regles(verifier(d), 'interdit').map(p => p.fichier).sort(),
    ['Outils/Alpha/z.js', 'Outils/Bravó/c.md', 'Outils/Delta/p.md', 'Outils/KILO/t.js', 'TOOLS/a.js', 'Tools/x.js', 'workshop/y.md']);
});
cas('interdit : les outils légitimes passent (Outils/Garde-robe, Outils/Animations, tous les dossiers réels de Outils/, fichiers à la racine de Outils/)', () => {
  const vrais = fs.readdirSync(path.join(__dirname, '..', '..')).filter(n => fs.statSync(path.join(__dirname, '..', '..', n)).isDirectory());
  assert.ok(vrais.includes(path.basename(require('./chemins.js').PROGRAMME)), 'le dossier du programme est parmi les vrais dossiers de Outils/');
  for (const n of vrais.concat(['Garde-robe', 'Animations', 'Catalogue'])) assert.strictEqual(G.cheminInterdit('Outils/' + n + '/x.js'), null, n);
  assert.strictEqual(G.cheminInterdit('Outils/alpha.md'), null); assert.strictEqual(G.cheminInterdit('Workshop/Core/alpha.js'), null);
  assert.ok(G.nomsBots().has('alpha') && G.nomsBots().has('kilo') && !G.nomsBots().has('echo'), 'liste lue dans la table bots seulement');
});
cas('interdit : un fichier qui existait avant (modifié seulement) n\'est pas signalé ; Steve n\'est pas concerné', () => {
  const d = depot({ 'Outils/Alpha/vieux.js': '1\n' });
  ecrire(d, 'Outils/Alpha/vieux.js', '2\n'); commit(d);
  assert.deepStrictEqual(verifier(d), []);
  ecrire(d, 'Tools/n.js', '1\n'); commit(d);
  assert.strictEqual(verifier(d).length, 1); assert.deepStrictEqual(verifier(d, { qui: 'steve' }), []);
});
cas('interdit : un MD de règles ajouté (REGLES-GROK-ENGINE.md, DECISIONS.md, LEXIQUE.md, REGLE-SOUHAIT.md, où qu\'il soit) ; un MD qui existait déjà, modifié, ne l\'est pas', () => {
  const d = depot({ 'Vieux/DECISIONS.md': 'a\n' });
  ecrire(d, 'Vieux/DECISIONS.md', 'b\n'); ecrire(d, 'Sources/Regles/REGLES-GROK-ENGINE.md', 'x\n'); ecrire(d, 'Jeux/UTL/Docs/decisions.md', 'x\n');
  ecrire(d, 'LEXIQUE.md', 'x\n'); ecrire(d, 'Workshop/Core/REGLE-SOUHAIT.md', 'x\n'); ecrire(d, 'Jeux/UTL/Docs/NOTES.md', 'x\n'); commit(d);
  const P = regles(verifier(d), 'interdit');
  assert.deepStrictEqual(P.map(p => p.fichier).sort(), ['Jeux/UTL/Docs/decisions.md', 'LEXIQUE.md', 'Sources/Regles/REGLES-GROK-ENGINE.md', 'Workshop/Core/REGLE-SOUHAIT.md']);
  assert.match(P[0].detail, /classeur/);
});
// Attribution (deux bots dans le même dépôt) : A = alpha (passe P-A, tâche T-A) ; B = bravo (passe P-B, tâche T-B), ouverte pendant la passe de A.
const A = { qui: 'alpha', tache: 'T-A', passe: 'P-A' };
const PB = { bot: 'bravo', passe: 'P-B', tache: 'T-B', debut: new Date(DEPUIS + 60e3).toISOString(), fin: null };
const avecB = Object.assign({ autres: [PB] }, A);
cas('attribution : le secret (et TriCatalogue, Outils/<bot>/, MD de règles) commité par B avec « T-B » ne bloque pas A ; il bloque B', () => {
  const d = depot();
  ecrire(d, 'b.js', 'k = "' + F.xai + '"\n'); ecrire(d, 'Tools/Catalogue/TriCatalogue/b.js', 'b\n'); ecrire(d, 'Outils/Bravo/c.js', '1\n');
  ecrire(d, 'Jeux/B/DECISIONS.md', 'x\n'); commit(d, 'Outil de Bravo (T-B)');
  const P = verifier(d, avecB); assert.deepStrictEqual(P, []); assert.strictEqual(P.nonAttribuables, 0);
  const PdeB = verifier(d, { qui: 'bravo', tache: 'T-B', passe: 'P-B', autres: [{ bot: 'alpha', passe: 'P-A', tache: 'T-A' }] });
  assert.deepStrictEqual(PdeB.map(p => p.regle).sort(), ['interdit', 'interdit', 'protege', 'secret']);
});
cas('attribution : le même secret dans un commit de A qui cite T-A (ou P-A) est signalé, même pendant la passe de B', () => {
  const d = depot(); ecrire(d, 'a.js', 'k = "' + F.xai + '"\n'); commit(d, 'Outil d\'Alpha (T-A)');
  const P = verifier(d, avecB); assert.strictEqual(regles(P, 'secret').length, 1); assert.strictEqual(P[0].origine, 'commit'); assert.strictEqual(P[0].attribue, true);
  const d2 = depot(); ecrire(d2, 'a.js', 'k = "' + F.xai + '"\n'); commit(d2, 'Outil\n\nPasse P-A.');
  assert.strictEqual(regles(verifier(d2, avecB), 'secret').length, 1);
  const d3 = depot(); ecrire(d3, 'a.js', 'k = "' + F.xai + '"\n'); commit(d3, 'Outil (T-AB, P-A2)'); // un id voisin ne compte pas
  const P3 = verifier(d3, avecB); assert.deepStrictEqual(P3, []); assert.strictEqual(P3.nonAttribuables, 1);
});
cas('attribution : un commit sans id pendant la passe de B = non attribuable, compté, pas bloquant ; A seul = vérifié et signalé', () => {
  const d = depot(); ecrire(d, 'x.js', 'k = "' + F.ghp + '"\n'); commit(d, 'travail sans id');
  const P = verifier(d, avecB); assert.deepStrictEqual(P, []); assert.strictEqual(P.nonAttribuables, 1);
  const Pseul = verifier(d, A); assert.strictEqual(regles(Pseul, 'secret').length, 1); assert.strictEqual(Pseul.nonAttribuables, 0);
});
cas('attribution : un commit qui porte « (Bravo) » est ignoré pour A (même seul) ; « (Alpha) » reste à A', () => {
  const d = depot(); ecrire(d, 'x.js', 'k = "' + F.ghp + '"\n'); commit(d, 'Garde-robe (Bravo) : lot 9');
  const P = verifier(d, A); assert.deepStrictEqual(P, []); assert.strictEqual(P.nonAttribuables, 0);
  const d2 = depot(); ecrire(d2, 'x.js', 'k = "' + F.ghp + '"\n'); commit(d2, 'Workshop (Alpha) : outil');
  assert.strictEqual(regles(verifier(d2, A), 'secret').length, 1);
  assert.ok(G.autreBot('bravo', 'alpha') && !G.autreBot('alpha', 'alpha') && !G.autreBot('steve', 'alpha'));
});
cas('attribution : un fichier non commité avec un secret est toujours signalé ; pendant la passe de B il est non attribuable (--pas-a-moi possible)', () => {
  const d = depot(); ecrire(d, 'brouillon.md', 'Webhook : ' + F.discord + '\n');
  const Pseul = verifier(d, A); assert.strictEqual(Pseul.length, 1); assert.strictEqual(Pseul[0].origine, 'travail'); assert.strictEqual(Pseul[0].attribue, true);
  const P = verifier(d, avecB); assert.strictEqual(P.length, 1); assert.strictEqual(P[0].regle, 'secret'); assert.strictEqual(P[0].attribue, false);
  assert.match(G.ligneProbleme(P[0]), /non attribuable/);
});
cas('attribution : un commit de A qui cite T-A sur la branche d\'un worktree (Grok Build) est toujours vu', () => {
  const d = depot(), wt = path.join(DIR, 'wt' + nd);
  git(d, 'worktree', 'add', '-q', '-b', 'grok-build-A', wt);
  ecrire(wt, 'w.js', 'k = "' + F.sk + '"\n'); commit(wt, 'Grok Build : outil (T-A)');
  const P = verifier(d, avecB); assert.strictEqual(regles(P, 'secret').length, 1); assert.strictEqual(P[0].fichier, 'w.js');
});
// Licence du son (profil de India) : un fichier audio ajouté sous Catalog/Sounds/ ou Catalog/Music/ dont l'article n'a pas de licence notée.
const FICHE = l => JSON.stringify(l === undefined ? { nom: 'x' } : { nom: 'x', licence: l });
cas('licence : audio ajouté (commit ou non commité) sans fiche, avec licence vide ou absente = refusé ; licence notée ou « à vérifier » = accepté', () => {
  const d = depot({ 'Catalog/Sounds/Vide/fiche.json': FICHE(''), 'Catalog/Music/Ok/fiche.json': FICHE('CC0'), 'Catalog/Music/Vieux/fiche.json': FICHE('à vérifier (ancien projet)') });
  ecrire(d, 'Catalog/Music/India/chanson.mp3', 'a'); ecrire(d, 'Catalog/Sounds/Vide/v.wav', 'a'); ecrire(d, 'Catalog/Sounds/Absente/fiche.json', FICHE()); ecrire(d, 'Catalog/Sounds/Absente/a.ogg', 'a');
  ecrire(d, 'Catalog/Music/Ok/Essais/m.mp3', 'a'); ecrire(d, 'Catalog/Music/Vieux/m.flac', 'a'); ecrire(d, 'Catalog/Sounds/Vide/notes.md', 'x\n'); commit(d);
  ecrire(d, 'Catalog/Sounds/Brouillon/b.wav', 'a'); // non commité
  const P = regles(verifier(d), 'licence');
  assert.deepStrictEqual(P.map(p => p.fichier).sort(), ['Catalog/Music/India/chanson.mp3', 'Catalog/Sounds/Absente/a.ogg', 'Catalog/Sounds/Brouillon/b.wav', 'Catalog/Sounds/Vide/v.wav']);
  assert.strictEqual(P.find(p => p.fichier === 'Catalog/Sounds/Brouillon/b.wav').origine, 'travail');
  assert.match(G.ligneProbleme(P[0]), /^licence du son : .*sans licence notée/);
});
cas('licence : un audio déjà présent avant la passe (modifié, ou fiche vidée depuis) n\'est pas signalé ; renommé dans le catalogue non plus ; Pack/ ignoré', () => {
  const d = depot({ 'Catalog/Music/India/vieux.mp3': 'a', 'Catalog/Sounds/A/fiche.json': FICHE('CC0'), 'Catalog/Sounds/A/a.wav': 'a', 'Catalog/Sounds/A/r.wav': 'r' });
  ecrire(d, 'Catalog/Music/India/vieux.mp3', 'b'); ecrire(d, 'Catalog/Sounds/A/fiche.json', FICHE('')); git(d, 'add', '-A');
  fs.mkdirSync(path.join(d, 'Catalog/Sounds/B')); git(d, 'mv', 'Catalog/Sounds/A/r.wav', 'Catalog/Sounds/B/r.wav'); ecrire(d, 'Catalog/Sounds/Pack/p.wav', 'a'); commit(d);
  assert.deepStrictEqual(regles(verifier(d), 'licence'), []);
});
cas('licence : l\'audio sans licence commité par B avec « T-B » ne bloque pas A ; il bloque B ; non commité pendant la passe de B = non attribuable', () => {
  const d = depot(); ecrire(d, 'Catalog/Sounds/B/b.wav', 'a'); commit(d, 'Sons de India (T-B)');
  assert.deepStrictEqual(verifier(d, avecB), []);
  assert.strictEqual(regles(verifier(d, { qui: 'india', tache: 'T-B', passe: 'P-B', autres: [{ bot: 'alpha', passe: 'P-A', tache: 'T-A' }] }), 'licence').length, 1);
  const d2 = depot(); ecrire(d2, 'Catalog/Music/X/x.mp3', 'a');
  const P = verifier(d2, avecB); assert.strictEqual(P.length, 1); assert.strictEqual(P[0].regle, 'licence'); assert.strictEqual(P[0].attribue, false);
});
cas('ligne de commande : le mode dépôt (code 1 + règle nommée, secret masqué)', () => {
  const run = (...a) => spawnSync(process.execPath, [path.join(__dirname, 'verif-gardes.js'), ...a], { encoding: 'utf8' });
  const d = depot(); ecrire(d, 'x.js', 'k = "' + F.msy + '"\n'); commit(d);
  const s = run('--depot', d, '--depuis', new Date(DEPUIS).toISOString(), '--qui', 'alpha'); assert.strictEqual(s.status, 1);
  assert.match(s.stdout, /secret : x\.js/); assert.ok(!s.stdout.includes(F.msy.slice(4)));
  const s2 = run('--depot', d, '--depuis', new Date(DEPUIS).toISOString(), '--qui', 'alpha', '--tache', 'T-A', '--autres', JSON.stringify([PB]));
  assert.strictEqual(s2.status, 0, s2.stdout); assert.match(s2.stdout, /0 problème\(s\).*1 commit\(s\) non attribuable/);
  assert.strictEqual(run('--autres', '{pas du json').status, 2);
  assert.strictEqual(run('--bidon').status, 2);
});
cas('le module et ce test passent leur propre contrôle des secrets', () => {
  for (const f of ['verif-gardes.js', 'test-verif-gardes.js']) fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').forEach((l, i) => assert.deepStrictEqual(G.secretsDansLigne(l), [], f + ':' + (i + 1)));
});

fs.rmSync(DIR, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');
