// Test du lot 4 de SoulForge (BRIEF-LOT4-GABARIT.md, 12 déc. 2026) : « SoulForge est le gabarit ». Une seule bibliothèque
// (soulforge_lib.py) ; la page (par l'API HTTP de module.js) et le bot (par soulforge.py) appellent les mêmes fonctions et
// obtiennent le même résultat ; la création fabrique le dossier en code (test d'or contre l'ancien modèle archivé) ; le
// vérificateur accepte la structure ; l'étape suivante ; les dossiers de l'ancienne organisation ; plus de logique dupliquée ;
// l'archive et le standard réduit au jugement.
// Sans Unreal : la prise SOULFORGE_SANS_UNREAL note la commande au lieu de lancer powershell.
// Tout ce qui écrit se fait sur deux copies jumelles temporaires (A : par l'API HTTP, origine page ; B : par la ligne de
// commande, origine cli), avec des copies de Vivian et d'Orlando et trois faux anciens dossiers ; le vrai dépôt est seulement lu.
//   node Tools/Characters/SoulForge/test-lot4.js      (5 à 8 minutes : le vérificateur tourne à chaque état)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');
const { Readable } = require('stream');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAI = path.join(ENGINE, 'Catalog', 'Characters');
const VRAI_DE = n => ({ Vivian: path.join(VRAI, 'BaseModels', 'Female'), Orlando: path.join(VRAI, 'BaseModels', 'Male') })[n] || path.join(VRAI, 'Cast', n); // migration du 13 déc. 2026
const VERIFICATEUR = path.join(VRAI, 'verifier_personnage.py');
const CLI = path.join(__dirname, 'soulforge.py');
const ARCHIVE = path.join(ENGINE, 'Archives', 'Gabarit-personnage');
const ANCIENS = ['The Owner', 'Rex', 'Grom'];

// ---- Deux copies jumelles ----
function peupler(racine) {
  const c = path.join(racine, 'Catalog', 'Characters'); fs.mkdirSync(c, { recursive: true });
  for (const n of ['Vivian', 'Orlando']) fs.cpSync(VRAI_DE(n), path.join(c, n), { recursive: true, preserveTimestamps: true });
  // trois faux anciens dossiers : un nom avec espace, un fiche.json illisible ; et une famille (jamais un ancien)
  const ancien = (n, t) => { fs.mkdirSync(path.join(c, n, 'references'), { recursive: true }); fs.writeFileSync(path.join(c, n, 'fiche.json'), t); };
  ancien('The Owner', JSON.stringify({ nom: 'The Owner', tenue: 'costume' })); ancien('Rex', '{ illisible'); ancien('Grom', '{}');
  fs.mkdirSync(path.join(c, 'Humains', 'Lisa'), { recursive: true }); fs.writeFileSync(path.join(c, 'Humains', 'fiche.json'), '{}');
  return c;
}
const RA = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-lot4-a-')), RB = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-lot4-b-'));
const A = peupler(RA), B = peupler(RB);
const TRACE = path.join(RA, 'trace.txt');
Object.assign(process.env, { SOULFORGE_PERSONNAGES: A, VISIONNEUSE_RACINE: RA, SOULFORGE_TRACE: TRACE, SOULFORGE_SANS_UNREAL: path.join(RA, 'lancements.jsonl'), SOULFORGE_UNREAL_OUVERT: 'non' });
delete process.env.SOULFORGE_ESSAI_UNREAL;
const envB = Object.assign({}, process.env, { SOULFORGE_PERSONNAGES: B, VISIONNEUSE_RACINE: RB, SOULFORGE_SANS_UNREAL: path.join(RB, 'lancements.jsonl'), PYTHONIOENCODING: 'utf-8' });

const S = require('./module.js');
const PY = S.PYTHON();
const lire = f => fs.readFileSync(f, 'utf8');
const md5 = f => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
const instantane = d => { const l = []; const f = (x, r) => { let es = []; try { es = fs.readdirSync(x, { withFileTypes: true }); } catch (e) { return; } for (const e of es) { const p = path.join(x, e.name), q = r + '/' + e.name; if (e.isDirectory()) { l.push(q + '/'); f(p, q); } else l.push(q + ':' + fs.statSync(p).size + ':' + fs.statSync(p).mtimeMs); } }; f(d, ''); return l.sort().join('\n'); };
// Arbre de fichiers : nom -> octets (en clair pour le texte), dates et heures masquées.
const BINAIRE = /\.(png|jpe?g|webp|mp4|uasset|glb|fbx|wav)$/i;
const masquerTexte = (t, racine, json) => {
  let s = t;
  if (racine) for (const r of [racine, JSON.stringify(racine).slice(1, -1)]) s = s.split(r).join('<RACINE>');
  return s.replace(/soulforge-corps-\d+-\d+\.json/g, 'soulforge-corps-<pid>-<ms>.json').replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '<instant>')
    .replace(/\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?/g, '<horodatage>').replace(/\d{4}-\d{2}-\d{2}/g, '<date>').replace(/\b1\d{12}(\.\d+)?\b/g, json ? '"<ms>"' : '<ms>');
};
const masquer = (o, racine) => JSON.parse(masquerTexte(JSON.stringify(o), racine, true));
function arbre(d, masque) {
  const o = {}; const f = (x, r) => { for (const e of fs.readdirSync(x, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const p = path.join(x, e.name), q = (r ? r + '/' : '') + e.name, k = masque ? masquerTexte(q) : q;
    if (e.isDirectory()) { o[k + '/'] = ''; f(p, q); } else o[k] = BINAIRE.test(e.name) ? 'md5:' + md5(p) : (masque ? masquerTexte(lire(p)) : fs.readFileSync(p).toString('base64')); } };
  f(d, ''); return o;
}
// L'API HTTP du module (le chemin de la page) : { code, j }.
async function http(methode, sous, corps) {
  const u = new URL('http://x/m/soulforge/api/' + sous);
  const req = Readable.from(corps !== undefined ? [Buffer.from(JSON.stringify(corps))] : []); req.method = methode;
  return new Promise((ok, ko) => { const res = { writeHead(c) { this.c = c; }, end(t) { ok({ code: this.c, j: JSON.parse(t) }); } }; S.api(req, res, u.pathname.split('/api/')[1], u).then(t => { if (!t) ko(new Error('route absente : ' + methode + ' ' + sous)); }, ko); });
}
const q = (sous, o) => sous + '?' + new URLSearchParams(o).toString();
// La ligne de commande (le chemin du bot), sur la copie B : { code (sortie), j }.
let nEntree = 0;
function cli(args, entree, env) {
  const a = ['-B', '-X', 'utf8', CLI, ...args, '--json'];
  if (entree !== undefined) { const f = path.join(RB, 'entree-' + (nEntree++) + '.json'); fs.writeFileSync(f, JSON.stringify(entree)); a.push('--entree', f); }
  return new Promise(ok => execFile(PY, a, { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 32e6, env: env || envB },
    (e, stdout, stderr) => { let j = null; try { j = JSON.parse(stdout); } catch (x) { /* */ } ok({ code: e ? e.code : 0, j, stderr }); }));
}
const py = (code, env) => JSON.parse(execFileSync(PY, ['-B', '-X', 'utf8', '-c', 'import sys, json; sys.path.insert(0, ' + JSON.stringify(path.dirname(VERIFICATEUR)) + '); sys.path.insert(0, ' + JSON.stringify(__dirname) + '); ' + code],
  { cwd: ENGINE, encoding: 'utf8', windowsHide: true, env: env || process.env }));
const verifJson = d => new Promise(ok => execFile(PY, ['-B', '-X', 'utf8', VERIFICATEUR, '--json', d], { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 8e6 }, (e, stdout) => ok(JSON.parse(stdout))));
const traces = () => fs.existsSync(TRACE) ? lire(TRACE).split(/\r?\n/).filter(Boolean).map(l => { const [heure, fonction, origine, entree] = l.split('\t'); return { heure, fonction, origine, entree }; }) : [];
// Le même geste par la page (A) et par le bot (B) : même JSON (dates et heures masquées, et la racine de chaque copie).
async function jumeaux(quoi, methode, sous, corps, args, entree) {
  const h = await http(methode, methode === 'GET' ? q(sous, corps) : sous, methode === 'GET' ? undefined : corps), c = await cli(args, entree);
  assert.ok(h.j && c.j, quoi + ' : réponses lisibles ' + (c.stderr || ''));
  assert.deepStrictEqual(masquer(h.j, RA), masquer(c.j, RB), quoi + ' : même JSON par la page et par le bot');
  assert.strictEqual(h.code === 200, c.code === 0, quoi + ' : même issue');
  return h;
}

// Ce qui ne doit pas bouger dans le vrai dépôt.
const vrai = () => fs.readdirSync(VRAI).sort().join('|') + '\n' + ['Vivian', 'Orlando'].map(n => instantane(VRAI_DE(n))).join('\n');
const AVANT_VRAI = vrai();
const anciensAvant = d => ANCIENS.map(n => instantane(path.join(d, n))).join('\n');
const ANCIENS_A = anciensAvant(A), ANCIENS_B = anciensAvant(B);

let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
(async () => {
  try {
    // ---- (a) Les mêmes fonctions : la table des gestes, les routes du module, les appels de la page, les sous-commandes ----
    const T = await S.table(), tCli = await cli(['gestes']);
    assert.deepStrictEqual(T, tCli.j.gestes, 'le module prend sa table dans la bibliothèque');
    const routes = T.map(g => g.route);
    assert.strictEqual(new Set(routes).size, routes.length, 'une route par geste');
    for (const f of ['lister_personnages', 'etat_personnage', 'etape_suivante', 'creer_personnage', 'lire_fiche', 'enregistrer_fiche', 'lire_stats', 'enregistrer_stats', 'preuves', 'valider', 'retirer_oui', 'ouvrir_corps', 'suivi_corps', 'structure'])
      assert.ok(T.some(g => g.fonction === f), 'geste ' + f);
    const srcModule = lire(path.join(__dirname, 'module.js'));
    assert.ok(!/sous === |'(personnages|etat|nouveau|fiche|stats|preuves|valider|retirer|ouvrir|suivi|suivante|structure)'/.test(srcModule), 'module.js ne recopie aucune route : il lit la table');
    for (const g of T) {
      const r = await cli(g.commande.split(' '));
      assert.notStrictEqual(r.code, 2, 'sous-commande connue : ' + g.commande); assert.ok(r.j && typeof r.j.ok === 'boolean', g.commande + ' rend un objet JSON');
    }
    assert.strictEqual((await cli(['inconnu'])).code, 2, 'un geste inconnu : mauvaise commande');
    assert.strictEqual(lancementsDe(RB).length, 0, 'ouvrir sans prénom ne lance rien');
    const page = lire(path.join(__dirname, 'page.html')), appels = new Set();
    for (const m of page.matchAll(/appel\('api\/(\w+)[^']*'(\s*,\s*\{)?/g)) appels.add((m[2] ? 'POST ' : 'GET ') + m[1]);
    for (const m of page.matchAll(/appel\('api\/' \+ \(oui \? '(\w+)' : '(\w+)'\), \{/g)) { appels.add('POST ' + m[1]); appels.add('POST ' + m[2]); }
    assert.ok(!/fetch\('api|fetch\("api/.test(page), 'la page passe toujours par appel()');
    for (const a of appels) assert.ok(T.some(g => g.route === a && g.page), 'appel de la page sans geste : ' + a);
    for (const g of T) assert.strictEqual(appels.has(g.route), g.page, 'colonne « page » de ' + g.fonction);
    const hs = await http('GET', 'structure'); assert.strictEqual(hs.code, 200); assert.strictEqual(hs.j.gabarit_d_accord, true);
    assert.deepStrictEqual(hs.j, (await cli(['structure'])).j, 'structure : même description par l\'API et par la ligne de commande');
    cas('(a) une table des gestes : chaque route du module et chaque appel de la page y ont leur ligne, chaque geste a sa sous-commande (' + T.length + ' gestes)');

    // ---- (b) Même résultat pour la création, et la même fonction appelée (trace) ----
    fs.rmSync(TRACE, { force: true });
    const hc = await http('POST', 'nouveau', { prenom: 'Essai' }), cc = await cli(['creer', 'Essai']);
    assert.strictEqual(hc.code, 200, JSON.stringify(hc.j)); assert.strictEqual(cc.code, 0, cc.stderr);
    assert.deepStrictEqual(hc.j, { ok: true, prenom: 'Essai' }); assert.deepStrictEqual(cc.j, hc.j, 'même JSON');
    assert.deepStrictEqual(arbre(path.join(A, 'Essai')), arbre(path.join(B, 'Essai')), 'même arbre de fichiers, octet pour octet');
    const tc = traces().filter(t => t.fonction === 'creer_personnage');
    assert.deepStrictEqual(tc.map(t => [t.fonction, t.origine, t.entree]), [['creer_personnage', 'page', '{"prenom":"Essai"}'], ['creer_personnage', 'cli', '{"prenom":"Essai"}']]);
    cas('(b) Nouveau par la page (API) et par le bot (ligne de commande) : même JSON, même arbre ; la trace montre creer_personnage, origine page puis cli');

    // ---- (d) Test d'or : le dossier créé = l'ancien modèle, octet pour octet, sauf le prénom et la ligne Gabarit ----
    const modele = fs.existsSync(path.join(VRAI, '_Modele')) ? path.join(VRAI, '_Modele')
      : path.join(ARCHIVE, fs.readdirSync(ARCHIVE).filter(n => /^_Modele_\d{4}-\d{2}-\d{2}$/.test(n)).sort().pop());
    const or = arbre(path.join(A, 'Essai')), am = arbre(modele);
    assert.deepStrictEqual(Object.keys(or).sort(), Object.keys(am).sort(), 'mêmes fichiers et dossiers (.gitkeep compris)');
    // Le modèle archivé date d'avant la migration du Catalogue (13 déc. 2026) : ses chemins Catalogue/… sont lus traduits vers Catalog/….
    const MIGRE = t => t.replace(/Catalogue\/Animations/g, 'Catalog/Characters/Animations').replace(/Catalogue\/Personnages\//g, 'Catalog/Characters/');
    const migreB64 = v => v.startsWith('md5:') ? v : Buffer.from(MIGRE(Buffer.from(v, 'base64').toString('utf8')), 'utf8').toString('base64');
    for (const k of Object.keys(am)) {
      if (k === 'statut.json' || k === 'fiche.md') continue;
      assert.strictEqual(or[k], migreB64(am[k]), k + ' identique octet pour octet');
    }
    const st = JSON.parse(lire(path.join(A, 'Essai', 'statut.json'))), stM = JSON.parse(lire(path.join(modele, 'statut.json')));
    assert.strictEqual(lire(path.join(A, 'Essai', 'statut.json')), lire(path.join(modele, 'statut.json')).replace('"personnage": null', '"personnage": "Essai"'), 'statut.json : seul « personnage » change');
    assert.strictEqual(st.personnage, 'Essai'); assert.strictEqual(stM.personnage, null);
    const ficheM = MIGRE(lire(path.join(modele, 'fiche.md'))).split('\n'), ficheE = lire(path.join(A, 'Essai', 'fiche.md'));
    const attendue = ficheM.map((l, i) => i === 0 ? l.replace('<Prénom>', 'Essai') : l).filter(l => !/^(Modèle|Gabarit) : /.test(l));
    attendue.splice(ficheM.findIndex(l => /^(Modèle|Gabarit) : /.test(l)), 0, 'Gabarit : le code de SoulForge (Tools/Characters/SoulForge/soulforge_lib.py).');
    assert.strictEqual(ficheE, attendue.join('\n'), 'fiche.md : seuls le prénom de la première ligne et la ligne Gabarit changent');
    assert.ok(!ficheE.includes('\r') && !ficheE.startsWith('﻿') && ficheE.endsWith('\n'), 'LF, sans BOM, fin de ligne finale, comme le modèle');
    cas('(d) test d\'or contre ' + path.relative(ENGINE, modele) + ' : mêmes fichiers et octets ; seuls « personnage », le prénom et la ligne Gabarit diffèrent');

    // ---- (e) Le vérificateur accepte la structure ----
    const E = path.join(A, 'Essai');
    const manque = d => py('import verifier_personnage as V; print(json.dumps(V.structure_manquante(' + JSON.stringify(d) + ')))');
    assert.deepStrictEqual(manque(E), [], 'structure_manquante est vide');
    const vE = await verifJson(E);
    for (const s of ['accueil', 'fiche', 'stats', 'voix', 'tenue', 'animations', 'corps']) assert.strictEqual(vE.sections[s].presente, true, s + ' présente');
    assert.deepStrictEqual([vE.sections.references.presente, vE.sections.references.problemes], [false, ['references/visage.png absent', 'references/pose.png absent (tpose.png accepté)']], 'références : seulement absentes faute de photo');
    assert.deepStrictEqual([vE.sections.visage.presente, vE.sections.visage.problemes], [false, ['references/visage.png absent', 'coiffure absente de tenue.json']], 'visage : faute de photo (et de coiffure)');
    const tout = JSON.stringify(vE);
    assert.ok(!/illisible|JSON|mal formé|doit être|absent\(s\) de la fiche|section manquante/.test(tout), 'aucun JSON illisible, aucun problème de format');
    const vM = await verifJson(modele);
    assert.deepStrictEqual(vE.sections, vM.sections, 'même résultat que le contrôle de l\'ancien modèle'); assert.deepStrictEqual(vE.infos, vM.infos);
    const C = path.join(RA, 'manque', 'Essai'); fs.cpSync(E, C, { recursive: true });
    fs.rmSync(path.join(C, 'stats.json')); fs.rmSync(path.join(C, 'voix', 'voix.json'));
    assert.deepStrictEqual(manque(C), ['stats.json', 'voix/voix.json']);
    fs.rmSync(path.join(C, 'references'), { recursive: true }); assert.deepStrictEqual(manque(C), ['stats.json', 'voix/voix.json', 'references/']);
    cas('(e) le vérificateur accepte la structure : structure_manquante vide, sept sections présentes, références et visage absentes faute de photo, même résultat que l\'ancien modèle ; un fichier enlevé est nommé');

    // ---- (f) Refus : tous les codes du lot 1, rien d'écrit, aucun .creation-* ----
    const avantA = instantane(A), avantB = instantane(B);
    for (const [p, code] of [['vivian', 'prenomExiste'], ['ESSAI', 'prenomExiste'], ['Humains', 'prenomExiste'], ['', 'prenomVide'], ['   ', 'prenomVide'], [null, 'prenomVide'],
      ['Jean Paul', 'prenomCaracteres'], ['../Evil', 'prenomCaracteres'], ['a/b', 'prenomCaracteres'], ['Zoé!', 'prenomCaracteres'], ['_Cache', 'prenomSouligne'],
      ['con', 'prenomReserve'], ['LPT1', 'prenomReserve'], ['x'.repeat(41), 'prenomLong']]) {
      const h = await http('POST', 'nouveau', { prenom: p }), c = await cli(['creer'], { prenom: p });
      assert.deepStrictEqual([h.code, h.j.ok, h.j.code], [400, false, code], String(p));
      assert.deepStrictEqual(c.j, h.j, String(p) + ' : même refus par le bot'); assert.strictEqual(c.code, 1);
    }
    const h0 = await http('POST', 'nouveau', { prenom: 'vivian' }); assert.deepStrictEqual([h0.j.erreur, h0.j.vars], ['« Vivian » existe déjà.', { p: 'Vivian' }]);
    assert.strictEqual(instantane(A), avantA, 'rien d\'écrit (A)'); assert.strictEqual(instantane(B), avantB, 'rien d\'écrit (B)');
    for (const d of [A, B]) assert.ok(!fs.readdirSync(d).some(n => n.startsWith('.creation')), 'aucun .creation-* qui reste');
    cas('(f) refus : prenomExiste (casse ignorée, familles comprises), prenomVide, prenomCaracteres, prenomSouligne, prenomReserve, prenomLong ; même refus par la page et le bot ; rien d\'écrit');

    // ---- (c) Même épreuve pour etat, etape_suivante, enregistrer_fiche, enregistrer_stats, valider, retirer_oui, ouvrir_corps ----
    fs.rmSync(TRACE, { force: true });
    await jumeaux('etat', 'GET', 'etat', { prenom: 'Vivian' }, ['etat', 'Vivian']);
    await jumeaux('etape_suivante', 'GET', 'suivante', { prenom: 'Vivian' }, ['suivante', 'Vivian']);
    const lf = await jumeaux('lire_fiche', 'GET', 'fiche', { prenom: 'Vivian' }, ['fiche', 'Vivian']);
    const texte = lire(path.join(A, 'Vivian', 'fiche.md')).replace('- Origine : à définir (Livre de lore)', '- Origine : texte d\'essai du lot 4');
    assert.notStrictEqual(texte, lire(path.join(A, 'Vivian', 'fiche.md')));
    const ef = await jumeaux('enregistrer_fiche', 'POST', 'fiche', { prenom: 'Vivian', version: lf.j.fiche.version, texte }, ['fiche', 'Vivian', '--ecrire'], { version: lf.j.fiche.version, texte });
    assert.ok(ef.j.copie, 'une copie datée');
    const ls = await jumeaux('lire_stats', 'GET', 'stats', { prenom: 'Vivian' }, ['stats', 'Vivian']);
    const donnees = structuredClone(ls.j.stats.donnees); donnees.attributs.Force = 3;
    await jumeaux('enregistrer_stats', 'POST', 'stats', { prenom: 'Vivian', version: ls.j.stats.version, donnees }, ['stats', 'Vivian', '--ecrire'], { version: ls.j.stats.version, donnees });
    const hv = await jumeaux('valider', 'POST', 'valider', { prenom: 'Vivian', etape: 'stats' }, ['valider', 'Vivian', 'stats']);
    assert.strictEqual(hv.j.personnage.etapes.find(x => x.cle === 'stats').etat, 'fait');
    await jumeaux('retirer_oui', 'POST', 'retirer', { prenom: 'Vivian', etape: 'stats' }, ['retirer', 'Vivian', 'stats']);
    await jumeaux('valider (refus)', 'POST', 'valider', { prenom: 'Vivian', etape: 'fiche' }, ['valider', 'Vivian', 'fiche']);
    const ho = await jumeaux('ouvrir_corps', 'POST', 'ouvrir', { prenom: 'Vivian' }, ['ouvrir', 'Vivian']);
    assert.strictEqual(ho.j.lance, true); assert.strictEqual(ho.j.pid, null, 'prise SOULFORGE_SANS_UNREAL : rien ne démarre');
    const [la, lb] = [lancementsDe(RA), lancementsDe(RB)];
    assert.strictEqual(la.length, 1); assert.strictEqual(lb.length, 1);
    assert.deepStrictEqual(masquer(la[0], RA), masquer(lb[0], RB), 'même commande powershell et mêmes arguments');
    assert.deepStrictEqual(la[0].commande.slice(0, 5).concat(la[0].commande.slice(10, 11)), ['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '-PasserLaMain']);
    await jumeaux('ouvrir_corps (lancement en cours)', 'POST', 'ouvrir', { prenom: 'Vivian' }, ['ouvrir', 'Vivian']);
    await jumeaux('suivi_corps', 'GET', 'suivi', { prenom: 'Vivian' }, ['suivi', 'Vivian']);
    await jumeaux('preuves', 'GET', 'preuves', { prenom: 'Vivian', etape: 'corps' }, ['preuves', 'Vivian', 'corps']);
    assert.deepStrictEqual(arbre(path.join(A, 'Vivian'), true), arbre(path.join(B, 'Vivian'), true), 'même arbre de Vivian après les mêmes gestes (dates masquées)');
    const tr = traces();
    for (const f of ['etat_personnage', 'etape_suivante', 'enregistrer_fiche', 'enregistrer_stats', 'retirer_oui', 'ouvrir_corps', 'suivi_corps', 'preuves']) {
      const l = tr.filter(t => t.fonction === f).map(t => t.origine);
      assert.ok(l.length >= 2 && l.filter(o => o === 'page').length === l.filter(o => o === 'cli').length, f + ' : appelée par la page et par le bot (' + l.join(', ') + ')');
    }
    assert.deepStrictEqual(tr.filter(t => t.fonction === 'valider').map(t => t.origine), ['page', 'cli', 'page', 'cli']);
    cas('(c) etat, etape_suivante, fiche, stats, valider, retirer_oui, ouvrir_corps (SOULFORGE_SANS_UNREAL), suivi et preuves : même JSON et même arbre par la page et par le bot (dates masquées) ; trace page/cli');

    // ---- (g) L'étape suivante ----
    const sE = (await http('GET', q('suivante', { prenom: 'Essai' }))).j;
    assert.deepStrictEqual(sE, { ok: true, prenom: 'Essai', etape: 'fiche', etat: 'a_faire', raison: sE.raison, geste: 'enregistrer_fiche', termine: false });
    assert.match(sE.raison, /^25 champ\(s\) obligatoire\(s\) vide\(s\)/); assert.ok(!sE.raison.includes('\n'), 'une ligne');
    // Vivian (copie A) : on remplit sa fiche, puis on valide chaque étape que la suivante donne
    let lf2 = (await http('GET', q('fiche', { prenom: 'Vivian' }))).j;
    const t2 = lire(path.join(A, 'Vivian', 'fiche.md')).replace('- Place dans le monde : à définir (Livre de lore)', '- Place dans le monde : texte d\'essai').replace('- Histoire : à définir (Livre de lore)', '- Histoire : texte d\'essai');
    assert.strictEqual((await http('POST', 'fiche', { prenom: 'Vivian', version: lf2.fiche.version, texte: t2 })).code, 200);
    let e = (await http('GET', q('etat', { prenom: 'Vivian' }))).j.personnage;
    const ORDRE = ['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations', 'voix'], vues = [];
    for (let tour = 0; tour < 10; tour++) {
      const s = (await http('GET', q('suivante', { prenom: 'Vivian' }))).j;
      const premiere = e.etapes.find(x => x.etat !== 'fait' && x.etat !== 'sautee');
      if (!premiere) { assert.deepStrictEqual(s, { ok: true, prenom: 'Vivian', etape: null, termine: true }); break; }
      assert.deepStrictEqual([s.etape, s.etat, s.termine], [premiere.cle, premiere.etat, false], 'cohérente avec etat');
      assert.strictEqual(s.etat, 'valide', s.etape + ' : ' + s.raison); assert.strictEqual(s.geste, 'valider');
      if (vues.length) assert.ok(ORDRE.indexOf(s.etape) > ORDRE.indexOf(vues[vues.length - 1]), 'la suivante avance');
      vues.push(s.etape);
      const r = await http('POST', 'valider', { prenom: 'Vivian', etape: s.etape }); assert.strictEqual(r.code, 200, JSON.stringify(r.j));
      e = r.j.personnage;
    }
    assert.deepStrictEqual(vues, ['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations']);
    assert.strictEqual(e.progression.fait, 7);
    cas('(g) étape suivante : un neuf donne fiche (enregistrer_fiche) ; sur Vivian, elle avance fiche → … → animations en restant d\'accord avec etat, puis « termine »');

    // ---- (h) Les dossiers de l'ancienne organisation ----
    const hl = await http('GET', 'personnages'), cl = await cli(['liste']);
    assert.deepStrictEqual(hl.j.personnages.map(p => p.prenom), ['Essai', 'Orlando', 'Vivian']);
    assert.deepStrictEqual(hl.j.anciens, [{ nom: 'Grom', motif: 'fiche.json sans statut.json' }, { nom: 'Rex', motif: 'fiche.json sans statut.json' }, { nom: 'The Owner', motif: 'fiche.json sans statut.json' }]);
    assert.deepStrictEqual(masquer(cl.j, RB), masquer(hl.j, RA), 'même liste par le bot');
    for (const [p, pris] of [['rex', 'Rex'], ['GROM', 'Grom']]) { const h = await http('POST', 'nouveau', { prenom: p }); assert.deepStrictEqual([h.code, h.j.code, h.j.vars], [400, 'prenomExiste', { p: pris }]); }
    assert.strictEqual((await http('GET', q('etat', { prenom: 'The Owner' }))).code, 404, 'un ancien n\'est jamais ouvert');
    assert.strictEqual((await http('GET', q('preuves', { prenom: 'Rex', etape: 'fiche' }))).code, 404);
    assert.strictEqual(anciensAvant(A), ANCIENS_A, 'aucun ancien modifié (A)'); assert.strictEqual(anciensAvant(B), ANCIENS_B, 'aucun ancien modifié (B)');
    assert.strictEqual((page.match(/anciensAvis: '/g) || []).length, 2, 'avis en français et en anglais'); assert.match(page, /ANCIENS = l\.anciens \|\| \[\]/);
    cas('(h) anciens : Grom, Rex (fiche.json illisible) et The Owner (espace) signalés avec leur motif, la liste tient ; un prénom qui porte leur nom est refusé ; jamais ouverts ni modifiés');

    // ---- (i) Pas de logique dupliquée ----
    for (const n of ['fiche.md', 'stats.json', 'statut.json', 'tenue.json', 'animations.json', 'voix.json', 'corps.json', 'controle.png']) assert.ok(!srcModule.includes(n), 'module.js ne cite pas ' + n);
    assert.ok(!/fs\.(write|cp|rename|mkdir|rm|copy|unlink|append)/.test(srcModule), 'module.js n\'écrit rien');
    const fichiers = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', '*.js', '*.py', '*.html'], { cwd: ENGINE, encoding: 'utf8', maxBuffer: 64e6 }).split(/\r?\n/).filter(Boolean);
    const cites = fichiers.filter(f => !/^Archives\//.test(f) && !/(^|\/)captures[^/]*\//.test(f) && !/test-lot4\.js$/.test(f) && fs.existsSync(path.join(ENGINE, f)) && lire(path.join(ENGINE, f)).includes('_Modele'));
    assert.deepStrictEqual(cites, [], 'aucun .js, .py ou .html ne cite _Modele');
    assert.ok(!fs.existsSync(path.join(VRAI, '_Modele')), 'Catalog/Characters/_Modele n\'existe plus');
    assert.ok(!fs.existsSync(path.join(VRAI, 'Base', 'gabarit_personnage.md')), 'Base/gabarit_personnage.md n\'existe plus');
    const lisez = lire(path.join(ARCHIVE, 'LISEZMOI.md')), lignes = [...lisez.matchAll(/^\| `([^`]+)` \| (\d+) \| ([0-9a-f]{32}) \| ([0-9a-f]{32}) \|/gm)];
    assert.ok(lignes.length >= 12, 'le tableau des empreintes (' + lignes.length + ' lignes)');
    for (const [, f, taille, avant, apres] of lignes) {
      const p = path.join(ARCHIVE, f); assert.ok(fs.existsSync(p), f);
      assert.strictEqual(avant, apres, f + ' : empreinte avant = après'); assert.strictEqual(md5(p), avant, f + ' : empreinte'); assert.strictEqual(fs.statSync(p).size, +taille);
    }
    assert.ok(lignes.some(l => /^_Modele_\d{4}-\d{2}-\d{2}\/fiche\.md$/.test(l[1])) && lignes.some(l => /^gabarit_personnage_\d{4}-\d{2}-\d{2}\.md$/.test(l[1])));
    cas('(i) module.js ne cite aucun fichier d\'un personnage et n\'écrit rien ; aucun .js/.py/.html ne cite _Modele ; _Modele et gabarit_personnage.md sont archivés, empreintes vérifiées (' + lignes.length + ' fichiers)');

    // ---- (j) STANDARD-PERSONNAGE.md : la référence de jugement ----
    const std = lire(path.join(VRAI, 'STANDARD-PERSONNAGE.md'));
    assert.ok(!/^\s*Catalog\\Characters\\<Prénom>\\\s*$/m.test(std) && !/^\s+fiche\.md\s+description/m.test(std), 'plus d\'arborescence');
    assert.ok(!/^#+\s*5\.[1-6]\b/m.test(std), 'plus de titres 5.1 à 5.6');
    assert.ok(!/\| Section \| Présente si \|/.test(std), 'plus de tableau de validation');
    assert.ok(std.includes('soulforge_lib.py') && std.includes('verifier_personnage.py'), 'cite la bibliothèque et le vérificateur');
    const chemins = [...std.matchAll(/(?:Catalogue|Outils|Sources|Archives)[\\/][^\s,;()«»*`'"|]+/g)].map(m => m[0].replace(/[.:]+$/, '')).filter(c => !/<[^>]+>/.test(c));
    assert.ok(chemins.length > 10, chemins.length + ' chemins');
    for (const c of chemins) assert.ok(fs.existsSync(path.join(ENGINE, c.replace(/\\/g, '/'))), 'chemin cité introuvable : ' + c);
    assert.ok(fs.readdirSync(ARCHIVE).some(n => /^STANDARD-PERSONNAGE_\d{4}-\d{2}-\d{2}\.md$/.test(n)), 'copie d\'archive du standard');
    cas('(j) STANDARD-PERSONNAGE.md sans arborescence, sans 5.1 à 5.6, sans tableau de validation ; cite soulforge_lib.py et verifier_personnage.py ; ' + chemins.length + ' chemins cités, tous existants ; copie d\'archive');

    // ---- (k) Le vrai dépôt ----
    assert.strictEqual(vrai(), AVANT_VRAI, 'les vrais Vivian, Orlando et la racine de Catalog/Characters n\'ont pas bougé');
    assert.ok(!['Essai', 'Essai-Bot'].some(n => fs.existsSync(path.join(VRAI, n)) || fs.existsSync(path.join(VRAI, 'Cast', n))), 'rien d\'Essai dans le vrai catalogue');
    cas('(k) le vrai Catalog/Characters, Vivian et Orlando sont inchangés ; rien d\'Essai');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally {
    for (const r of [RA, RB]) try { fs.rmSync(r, { recursive: true, force: true }); } catch (e) { /* */ }
    if (!process.exitCode) console.log('\n' + ok + ' cas ok');
  }
})();
function lancementsDe(racine) { const f = path.join(racine, 'lancements.jsonl'); return fs.existsSync(f) ? lire(f).split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)) : []; }
