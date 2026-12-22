// Test de l'accueil SoulForge (lot 1, ordre et section visage mis à jour au lot 2, gestes de soulforge_lib.py depuis le lot 4) : liste des personnages, état lu par verifier_personnage.py --json, règles des huit étapes, Nouveau et ses refus.
// Tout ce qui écrit se fait sur une COPIE de Catalog/Characters dans un dossier temporaire (SOULFORGE_PERSONNAGES) ; le vrai dossier est seulement lu.
// Le vérificateur tourne avec le Python d'Unreal 5.9 (environ 10 s par personnage) : compter une minute.
//   node Tools/Characters/SoulForge/test-accueil.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFile } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAI = path.join(ENGINE, 'Catalog', 'Characters');
const VRAI_DE = n => ({ Vivian: path.join(VRAI, 'BaseModels', 'Female'), Orlando: path.join(VRAI, 'BaseModels', 'Male') })[n] || path.join(VRAI, 'Cast', n); // migration du 13 déc. 2026
// Copie d'essai : <tmp>/Catalog/Characters avec Vivian, Orlando, le vérificateur, et des leurres hors standard (à ignorer). Plus de dossier modèle (lot 4).
const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-accueil-'));
const COPIE = path.join(RACINE, 'Catalog', 'Characters');
fs.mkdirSync(COPIE, { recursive: true });
for (const n of ['Vivian', 'Orlando']) fs.cpSync(VRAI_DE(n), path.join(COPIE, n), { recursive: true });
fs.copyFileSync(path.join(VRAI, 'verifier_personnage.py'), path.join(COPIE, 'verifier_personnage.py'));
for (const n of ['Base', 'Humains', 'Races', 'Robots', 'Animaux', 'References diverses', '_Brouillon', '.cache']) {
  fs.mkdirSync(path.join(COPIE, n), { recursive: true }); fs.writeFileSync(path.join(COPIE, n, 'fiche.md'), 'leurre\n'); fs.writeFileSync(path.join(COPIE, n, 'statut.json'), '{}');
}
fs.mkdirSync(path.join(COPIE, 'SansFiche')); // ni statut.json ni fiche.md : pas un personnage
process.env.SOULFORGE_PERSONNAGES = COPIE;
process.env.VISIONNEUSE_RACINE = RACINE;

const S = require('./module.js');
const VERIFICATEUR = path.join(ENGINE, 'Catalog', 'Characters', 'verifier_personnage.py');
// Lot 4 : les gestes sont ceux de soulforge_lib.py, appelés par le module (le même chemin que la page).
const G = (fonction, entree) => S.geste(fonction, entree);
const liste = async () => (await G('lister_personnages')).personnages;
const etat = async prenom => (await G('etat_personnage', { prenom })).personnage;
const lib = expr => new Promise((ok, ko) => execFile(S.PYTHON(), ['-B', '-X', 'utf8', '-c', 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import soulforge_lib as L; print(json.dumps(L.js(' + expr + '), ensure_ascii=False))'],
  { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6 }, (e, stdout, stderr) => { try { ok(JSON.parse(stdout)); } catch (x) { ko(new Error(stderr || x.message)); } }));
const instantane = d => { const l = []; const f = (x, r) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name), q = r + '/' + e.name; if (e.isDirectory()) { l.push(q + '/'); f(p, q); } else l.push(q + ':' + fs.statSync(p).size + ':' + fs.statSync(p).mtimeMs); } }; f(d, ''); return l.sort().join('\n'); };
// Le vrai dossier : ses noms de premier niveau, et les trois dossiers que le test copie (d'autres bots peuvent toucher le reste).
const vrai = () => fs.readdirSync(VRAI).sort().join('|') + '\n' + ['Vivian', 'Orlando'].map(n => instantane(VRAI_DE(n))).join('\n');
const AVANT_VRAI = vrai();
const python = (args) => new Promise(ok => execFile(S.PYTHON(), ['-B', '-X', 'utf8', VERIFICATEUR, ...args], { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6 },
  (e, stdout) => ok({ code: e ? e.code : 0, sortie: stdout })));
const sections = j => Object.fromEntries(Object.entries(j.sections).map(([k, s]) => [k, { presente: s.presente, valide: s.valide, validee_par_steve: s.validee_par_steve, problemes: s.problemes }]));

let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
(async () => {
  try {
    // ---- 1. La liste ----
    const l = await liste();
    assert.deepStrictEqual(l.map(p => p.prenom), ['Orlando', 'Vivian']);
    assert.deepStrictEqual(l.map(p => p.visage), ['Catalog/Characters/Orlando/references/visage.png', 'Catalog/Characters/Vivian/references/visage.png']);
    cas('la liste donne exactement Orlando et Vivian (dossiers hors standard, _ et . ignorés), avec leur visage');

    // ---- 2. L'état réel, comparé au vérificateur lancé sur les vrais dossiers (lecture seule) ----
    const [eV, eO, jV, jO, tV] = await Promise.all([etat('Vivian'), etat('Orlando'),
      python(['--json', VRAI_DE('Vivian')]), python(['--json', VRAI_DE('Orlando')]), python([VRAI_DE('Vivian')])]);
    for (const [e, j] of [[eV, jV], [eO, jO]]) {
      const v = JSON.parse(j.sortie); assert.strictEqual(j.code, 1, 'pas validé : code 1');
      for (const cle of ['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations']) {
        const s = v.sections[cle], x = e.etapes.find(y => y.cle === cle);
        assert.strictEqual(x.etat, !s.valide ? 'a_faire' : s.validee_par_steve ? 'fait' : 'valide', e.prenom + ' ' + cle);
        assert.deepStrictEqual(x.problemes, s.problemes.length || s.presente ? s.problemes : ['section absente'], e.prenom + ' ' + cle + ' problèmes');
      }
      // État réel au 12 déc. 2026 : fiche à faire (Origine, Place dans le monde, Histoire), le reste valide, rien de validé par Steve.
      assert.deepStrictEqual(e.etapes.map(x => x.cle), ['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations', 'voix']);
      assert.deepStrictEqual(e.etapes.map(x => x.etat), ['a_faire', 'valide', 'valide', 'valide', 'valide', 'valide', 'valide', 'sautee'], e.prenom);
      assert.match(e.etapes[0].problemes.join(' '), /Origine, Place dans le monde, Histoire/);
      assert.deepStrictEqual(e.progression, { fait: 0, valide: 6, a_faire: 1, sautee: 1, total: 8 });
    }
    cas('Vivian et Orlando : état identique au vérificateur sur les vrais dossiers (fiche à faire, 6 valides, voix sautée)');

    // ---- 3. Les règles des étapes, sur des sorties du vérificateur fabriquées (visage compris : section du vérificateur depuis le lot 2) ----
    const sec = (valide, validee, problemes) => ({ presente: true, valide, validee_par_steve: validee, problemes: problemes || [] });
    const faux = { sections: { fiche: sec(false, false, ['champ vide']), stats: sec(true, false), references: sec(true, true), corps: { presente: false, valide: false, validee_par_steve: false, problemes: [] },
      tenue: sec(true, true), animations: sec(false, true, ['marche : non choisie']), voix: sec(true, true),
      visage: sec(false, false, ['references/visage.png absent', 'coiffure absente de tenue.json']) } };
    const d1 = path.join(RACINE, 'regles'); fs.mkdirSync(path.join(d1, 'references'), { recursive: true });
    const etapes = v => lib('L.etapes(json.loads(' + JSON.stringify(JSON.stringify(v)) + '))');
    let e = await etapes(faux);
    assert.deepStrictEqual(e.map(x => [x.cle, x.etat]), [['fiche', 'a_faire'], ['stats', 'valide'], ['references', 'fait'], ['corps', 'a_faire'], ['visage', 'a_faire'], ['tenue', 'fait'], ['animations', 'a_faire'], ['voix', 'sautee']]);
    assert.deepStrictEqual(e[3].problemes, ['section absente']); assert.deepStrictEqual(e[6].problemes, ['marche : non choisie'], 'validée par Steve mais plus valide : à faire');
    assert.deepStrictEqual(e[4].problemes, ['references/visage.png absent', 'coiffure absente de tenue.json']);
    for (const [v, attendu] of [[sec(true, false), 'valide'], [sec(true, true), 'fait']]) { e = await etapes(Object.assign({}, faux, { sections: Object.assign({}, faux.sections, { visage: v }) })); assert.strictEqual(e[4].etat, attendu); }
    assert.strictEqual(e[7].etat, 'sautee', 'voix sautée même valide et validée');
    cas('règles des étapes : à faire / valide / fait, visage et coiffure lus dans le vérificateur (fait possible), voix toujours sautée');

    // ---- 4. Nouveau : fabriqué par la bibliothèque (lot 4 : plus de dossier modèle), prénom dans statut.json et fiche.md ----
    const r = await G('creer_personnage', { prenom: '  Essai ' });
    assert.deepStrictEqual(r, { ok: true, prenom: 'Essai' });
    const E = path.join(COPIE, 'Essai'), st = await G('structure');
    const statut = JSON.parse(fs.readFileSync(path.join(E, 'statut.json'), 'utf8'));
    assert.strictEqual(statut.personnage, 'Essai');
    const statutM = st.formats['statut.json']; statutM.personnage = 'Essai';
    assert.deepStrictEqual(statut, statutM, 'seul le prénom change dans statut.json');
    const fiche = fs.readFileSync(path.join(E, 'fiche.md'), 'utf8');
    assert.strictEqual(fiche.split(/\r?\n/)[0], 'Fiche personnage : Essai');
    assert.ok(fiche.split(/\r?\n/).includes('Gabarit : le code de SoulForge (Tools/Characters/SoulForge/soulforge_lib.py).'), 'la fiche cite le code comme gabarit');
    for (const rel of st.fichiers_requis.concat(st.dossiers_crees)) assert.ok(fs.existsSync(path.join(E, rel)), 'fichier requis : ' + rel);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(E, 'tenue.json'), 'utf8')), st.formats['tenue.json']);
    assert.deepStrictEqual((await liste()).map(p => p.prenom), ['Essai', 'Orlando', 'Vivian']);
    assert.strictEqual((await liste())[0].visage, null, 'pas de visage : silhouette');
    assert.ok(!fs.readdirSync(COPIE).some(n => n.startsWith('.creation')), 'aucun reste de copie');
    const eE = await etat('Essai');
    assert.strictEqual(eE.etapes.length, 8); assert.ok(eE.etapes.every(x => x.etat === (x.cle === 'voix' ? 'sautee' : 'a_faire')), 'un personnage neuf : tout est à faire');
    cas('Nouveau « Essai » : fabriqué par soulforge_lib.py, prénom dans statut.json et fiche.md, carte dans la liste, tout à faire');

    // ---- 5. Refus, sans rien écrire ----
    const avant = instantane(COPIE);
    for (const [p, raison] of [['vivian', /existe déjà/], ['Humains', /existe déjà/], ['ESSAI', /existe déjà/], ['', /Donne un prénom/], ['   ', /Donne un prénom/], [null, /Donne un prénom/],
      ['Jean Paul', /Lettres, chiffres ou tiret/], ['../Evil', /Lettres/], ['a/b', /Lettres/], ['Zoé!', /Lettres/], ['_Cache', /ne commence pas par _/], ['con', /réservé/], ['x'.repeat(41), /trop long/]]) {
      await assert.rejects(G('creer_personnage', { prenom: p }), e => raison.test(e.message) && e.statut === 400 && /^(prenom|dossier)/.test(e.code), String(p));
    }
    assert.strictEqual(instantane(COPIE), avant, 'aucune écriture après un refus');
    assert.strictEqual(await lib('L.raison_prenom(L.nettoyer("Zoé-2"))'), null, 'lettres accentuées, chiffres et tiret acceptés');
    cas('Nouveau refuse un prénom existant (casse ignorée), vide, invalide ou commençant par _, sans rien écrire');

    // ---- 6. --json ne change pas la sortie texte ----
    const j = JSON.parse(jV.sortie), txt = tV.sortie.split(/\r?\n/);
    assert.strictEqual(tV.code, jV.code, 'mêmes codes de sortie');
    assert.ok(!tV.sortie.trim().startsWith('{'), 'le texte reste du texte');
    const ON = x => (x ? 'oui' : 'non'), ORDRE = ['accueil', 'fiche', 'stats', 'references', 'voix', 'tenue', 'animations', 'corps', 'visage'];
    const table = ORDRE.map(n => { const s = j.sections[n]; return [s.nom.padEnd(12), ON(s.presente).padEnd(9), ON(s.valide).padEnd(7), n === 'accueil' ? 'sans objet' : ON(s.validee_par_steve)].join(' '); });
    assert.deepStrictEqual(txt.slice(0, 1), ['Personnage : ' + j.dossier]);
    assert.deepStrictEqual(txt.slice(1, 3), ['Section      Présente  Valide  Validée par Steve', '-'.repeat(52)]);
    assert.deepStrictEqual(txt.slice(3, 12), table, 'la table texte correspond au JSON (Visage en dernier)');
    const details = ORDRE.flatMap(n => [...j.sections[n].problemes.map(p => '  - ' + j.sections[n].nom + ' : ' + p), ...j.sections[n].infos.map(i => '  - ' + j.sections[n].nom + ' (info) : ' + i)]).concat(j.infos.map(i => '  - ' + i));
    assert.deepStrictEqual(txt.slice(12, 13 + details.length), ['Détail :', ...details]);
    // Attente dérivée du JSON du même appel (13 déc. 2026) : indépendante de l'état vivant de la fiche, de la voix ou du visage de Vivian.
    const attend = ORDRE.filter(n => n !== 'accueil' && j.sections[n].valide && !j.sections[n].validee_par_steve).map(n => j.sections[n].nom).join(', ');
    assert.strictEqual(j.valide_complet, false, 'Vivian n\'est pas validée au complet');
    assert.strictEqual(txt[13 + details.length], 'Résultat : pas validé. Sections valides qui attendent le oui de Steve : ' + attend + '.');
    const aide = await python(['--help']); assert.strictEqual(aide.code, 2); assert.match(aide.sortie, /--json/);
    const seul = await python(['--json']); assert.strictEqual(seul.code, 2, '--json sans dossier : mauvaise commande');
    cas('--json : un seul objet JSON ; la sortie texte et les codes de sortie ne changent pas ; --help cite --json');

    assert.strictEqual(vrai(), AVANT_VRAI, 'le vrai Catalog/Characters n\'a pas bougé');
    cas('le vrai Catalog/Characters n\'est pas modifié');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally {
    try { fs.rmSync(RACINE, { recursive: true, force: true }); } catch (e) { /* */ }
    if (!process.exitCode) console.log('\n' + ok + ' cas ok');
  }
})();
