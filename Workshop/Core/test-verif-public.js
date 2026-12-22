// Test de verif-public.js (audit des instructions JAP-53, lot 2) : montants, offres, clés, lieu et langue, liste locale de noms.
// Dossiers TEMPORAIRES (hors de Grok_Engine) ; la vraie liste .keys/interdits-public.txt n'est jamais lue ni créée (--racine d'essai).
// Les faux secrets et les faux noms sont construits à l'exécution : ce fichier passe le contrôle des secrets de verif-gardes.js.
//   node Workshop/Core/test-verif-public.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');
// Config d'essai (jamais celle de l'installation) : le programme seul n'a aucune liste de lieux ni de noms ; la config d'essai en donne une.
const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'verif-public-cfg-'));
const cfgEcrire = o => fs.writeFileSync(path.join(CFG, 'workshop.json'), JSON.stringify(o));
cfgEcrire({ 'verif-public': { lieux: ['quebec(?:ois|oise|oises)?', 'canada', 'canadiens?', 'canadiennes?', 'canadians?', 'montreal', 'francais', 'francaise', 'francaises', 'french', 'francophones?'], noms: [] } });
process.env.WORKSHOP_CONFIG = path.join(CFG, 'workshop.json');
const V = require('./verif-public.js');
function dansConfig(cfg, code) { const f = path.join(CFG, 'c-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify(cfg));
  return spawnSync(process.execPath, ['-e', code], { cwd: __dirname, env: Object.assign({}, process.env, { WORKSHOP_CONFIG: f }), encoding: 'utf8' }).stdout.trim(); }
const G = require('./verif-gardes.js');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'verif-public-'));
const SANS = path.join(DIR, 'sans-liste'), AVEC = path.join(DIR, 'avec-liste');
fs.mkdirSync(SANS); fs.mkdirSync(path.join(AVEC, '.keys'), { recursive: true });
const FAUX = ['Zorbaline ' + 'Quistreau', 'Pétronille'];
fs.writeFileSync(path.join(AVEC, '.keys', 'interdits-public.txt'), '# faux noms du test\n' + FAUX.join('\n') + '\n\n');
const run = (args, entree) => spawnSync(process.execPath, [path.join(__dirname, 'verif-public.js'), ...args], { encoding: 'utf8', input: entree, windowsHide: true });
const regles = (texte, interdits) => V.verifierTexte(texte, interdits === undefined ? null : interdits).map(t => t.regle);
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('ok   ' + n); };

const al = n => 'Ab3' + 'k9Z'.repeat(n);
const CLE = 'xa' + 'i-' + al(8), HOOK = 'https://discord' + '.com/api/web' + 'hooks/' + '123456789012/' + al(10);

cas('a) montant : $, €, USD, CAD, EUR, dollars, euros, k$, M$, avant ou après le nombre', () => {
  for (const l of ['Prix : 5 $.', 'Seulement $5 !', '1 000 € de lots', '€15 le pack', '20 USD', 'USD 20', 'CAD 12,50', '9,99 EUR', '10 dollars',
    '3 euros', '50k$ levés', '2 M$ de budget', '1,5 m$']) assert.deepStrictEqual(regles(l), ['montant'], l);
});
cas('a) montant : un nombre sans devise, une devise sans nombre, une variable $HOME passent', () => {
  for (const l of ['3 niveaux et 12 cartes.', 'Version 2.0, sortie en 2027.', 'Prix en dollars à venir.', 'echo $HOME', 'le 5e euro-jeu']) assert.deepStrictEqual(regles(l), [], l);
});
cas('b) offre : code promo, promo code, coupon, rabais, % off, discount, offre spéciale (sans casse ni accents)', () => {
  for (const l of ['Code promo : BIENVENUE', 'Use promo code X', 'Un coupon par joueur', 'RABAIS de lancement', '30% off this week', '20 % OFF', 'Big discount', 'Offre SPECIALE ce soir'])
    assert.deepStrictEqual(regles(l), ['offre'], l);
});
cas('b) offre : « code », « promotion », « offrir » seuls passent', () => {
  for (const l of ['Le code du jeu est libre.', 'La promotion du personnage au rang 3.', 'Offrir une arme au marchand.', 'Spécial : un boss caché.']) assert.deepStrictEqual(regles(l), [], l);
});
cas('c) clé ou jeton : les motifs de verif-gardes.js (même fonction), jamais recopiés dans la sortie', () => {
  assert.deepStrictEqual(regles('Clé : ' + CLE), ['secret']); assert.deepStrictEqual(regles('Hook ' + HOOK), ['secret']);
  const t = V.verifierTexte('Clé : ' + CLE, null)[0]; assert.strictEqual(t.extrait, '(masqué)'); assert.deepStrictEqual([t.detail], G.secretsDansLigne('Clé : ' + CLE));
  const r = run(['-'], 'a\nClé : ' + CLE + '\n'); assert.strictEqual(r.status, 1); assert.ok(!r.stdout.includes(CLE.slice(4)), 'la clé ne doit jamais être affichée');
  assert.match(r.stdout, /\(entrée standard\):2/);
});
cas('c) clé ou jeton : un gabarit ou une mention du mot « clé » passent', () => {
  for (const l of ['Ta clé API : xa' + 'i-<ta-clé>', 'Pas de jeton dans ce post.', 'Lien : https://discord' + '.com/api/web' + 'hooks/<id>/<jeton>']) assert.deepStrictEqual(regles(l), [], l);
});
cas('d) lieu et langue : Québec, Quebec, Québécois, Canada, canadien, Canadian, Montréal, français, French, francophone, sans casse ni accents', () => {
  for (const l of ['Fait au Québec', 'Made in Quebec', 'un studio QUÉBÉCOIS', 'Canada', 'un dev canadien', 'Canadian indie', 'à Montreal', 'Jeu en français',
    'French dev', 'équipe francophone']) assert.deepStrictEqual(regles(l), ['lieu'], l);
  assert.match(V.verifierTexte('Fait à Montréal.', null)[0].detail, /sauf demande explicite/);
  assert.strictEqual(V.verifierTexte('Fait à Montréal.', null)[0].extrait, 'Fait à Montréal.', 'l\'extrait garde les accents de l\'original');
});
cas('d) lieu et langue : des mots voisins passent (France, Franck, canadair, Frenchie : mots entiers seulement)', () => {
  for (const l of ['Un jeu sur la France médiévale ?', 'Franck le forgeron', 'Les canadairs volent', 'Le chef québ', 'Frenchie']) assert.deepStrictEqual(regles(l), [], l);
});
cas('défaut neutre : sans config, aucune liste de lieux ni de noms ; les motifs génériques (montants, offres, clés) restent', () => {
  const code = "const V = require('./verif-public.js'); console.log(JSON.stringify({ termes: V.TERMES, quebec: V.verifierTexte('Fait au Québec, en français.', null).map(t => t.regle), montant: V.verifierTexte('Prix : 5 $', null).map(t => t.regle), liste: V.lireInterdits(" + JSON.stringify(SANS) + ") }));";
  const r = JSON.parse(dansConfig({}, code));
  assert.deepStrictEqual(r.termes, { lieux: [], noms: [] }); assert.deepStrictEqual(r.quebec, []); assert.deepStrictEqual(r.montant, ['montant']); assert.strictEqual(r.liste, null);
});
cas('config : les termes « lieux » et « noms » de la config sont cherchés (mots entiers, sans casse ni accents)', () => {
  const code = "const V = require('./verif-public.js'); console.log(JSON.stringify(V.verifierTexte('Fait au Québec. Merci Zorbaline.', V.lireInterdits(" + JSON.stringify(SANS) + ")).map(t => t.regle)));";
  assert.deepStrictEqual(JSON.parse(dansConfig({ 'verif-public': { lieux: ['quebec'], noms: ['zorbaline'] } }, code)), ['lieu', 'nom']);
});
cas('e) liste locale : chaque entrée cherchée sans casse ni accents, mot entier ; le commentaire et les lignes vides ignorés', () => {
  const I = V.lireInterdits(AVEC); assert.strictEqual(I.length, 2);
  assert.deepStrictEqual(regles('Merci à zorbaline   QUISTREAU pour les essais', I), ['nom']);
  assert.deepStrictEqual(regles('Bravo PETRONILLE !', I), ['nom']);
  assert.deepStrictEqual(regles('Merci à Zorbaline et à Pétronilles', I), [], 'mot entier seulement');
  assert.deepStrictEqual(regles('# faux noms du test', I), []);
});
cas('e) liste locale absente : dit « noms de personnes non vérifiés », n\'échoue pas ; présente : jamais affichée en entier', () => {
  assert.strictEqual(V.lireInterdits(SANS), null);
  const r = run(['--racine', SANS, '-'], 'Un texte sans souci.\n'); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /liste locale absente : noms de personnes non vérifiés/);
  const j = JSON.parse(run(['--racine', SANS, '--json', '-'], 'ok\n').stdout); assert.strictEqual(j.listeLocale.etat, 'absente');
  const r2 = run(['--racine', AVEC, '-'], 'Bravo Pétronille.\n'); assert.strictEqual(r2.status, 1); assert.match(r2.stdout, /nom de la liste locale \(entrée 3\)/);
  assert.ok(!r2.stdout.includes('Zorbaline') && !r2.stdout.includes('absente'), 'les autres entrées ne sont jamais affichées');
  const r3 = run(['--racine', AVEC, '--json', '-'], 'Rien.\n'); assert.strictEqual(r3.status, 0); assert.deepStrictEqual(JSON.parse(r3.stdout).listeLocale, { etat: 'lue', entrees: 2 });
  assert.ok(!r3.stdout.includes('Zorbaline') && !r3.stdout.includes('tronille'));
});
cas('dossier : lit les .md et .txt (sous-dossiers compris, pas les dossiers cachés ni les autres extensions) ; numéros de ligne justes', () => {
  const D = path.join(DIR, 'brouillons'); fs.mkdirSync(path.join(D, 'sous'), { recursive: true }); fs.mkdirSync(path.join(D, '.cache'));
  fs.writeFileSync(path.join(D, 'post.md'), '# Post\n\nNotre jeu à 5 $ !\n'); fs.writeFileSync(path.join(D, 'sous', 'page.txt'), 'Studio au Canada.\n');
  fs.writeFileSync(path.join(D, 'note.json'), '{"prix": "5 $"}\n'); fs.writeFileSync(path.join(D, '.cache', 'x.md'), 'coupon\n');
  const r = V.verifier([D], { racine: SANS });
  assert.strictEqual(r.fichiers, 2); assert.deepStrictEqual(r.trouvailles.map(t => path.basename(t.fichier) + ':' + t.ligne + ':' + t.regle), ['post.md:3:montant', 'page.txt:1:lieu']);
  const c = run(['--racine', SANS, D]); assert.strictEqual(c.status, 1); assert.match(c.stdout, /2 trouvaille\(s\) dans 2 texte\(s\)/); assert.match(c.stdout, /vraies marques/);
});
cas('ligne de commande : code 0 sans trouvaille, 2 sans cible, option inconnue ou fichier introuvable', () => {
  const f = path.join(DIR, 'propre.md'); fs.writeFileSync(f, 'Un jeu de survie en orbite, trois niveaux.\n');
  assert.strictEqual(run(['--racine', SANS, f]).status, 0);
  assert.strictEqual(run([]).status, 2); assert.strictEqual(run(['--bidon', f]).status, 2); assert.strictEqual(run([path.join(DIR, 'absent.md')]).status, 2);
});
cas('textes du programme sans trouvaille avec le défaut neutre : LISEZMOI.md, ARCHITECTURE.md, TriCatalogue/LISEZMOI.md (ils partent avec le programme)', () => {
  const W = path.join(__dirname, '..'); const f = path.join(CFG, 'vide.json'); fs.writeFileSync(f, '{}');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'verif-public.js'), '--racine', SANS, '--json', path.join(W, 'Core', 'LISEZMOI.md'), path.join(W, 'README.md'), path.join(W, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'LISEZMOI.md')],
    { encoding: 'utf8', env: Object.assign({}, process.env, { WORKSHOP_CONFIG: f }) });
  const j = JSON.parse(r.stdout); assert.strictEqual(j.fichiers, 3); assert.deepStrictEqual(j.trouvailles, []); assert.strictEqual(r.status, 0);
});
cas('le module et ce test passent le contrôle des secrets de verif-gardes.js', () => {
  for (const f of ['verif-public.js', 'test-verif-public.js']) fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').forEach((l, i) => assert.deepStrictEqual(G.secretsDansLigne(l), [], f + ':' + (i + 1)));
});

fs.rmSync(DIR, { recursive: true, force: true }); fs.rmSync(CFG, { recursive: true, force: true });
console.log('\n' + ok + ' cas, tous passés.');
