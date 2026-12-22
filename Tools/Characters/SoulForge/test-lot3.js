// Test du lot 3 de SoulForge, côté Node (brief du 12 déc. 2026, BRIEF-LOT3-CORPS.md), sans Unreal : « Ouvrir dans SoulForge »
// (refus : corps.json absent, asset absent, Unreal déjà ouvert, lancement en cours ; arguments du lancement), la taille et le
// sexe lus dans la fiche, la preuve du corps relue après un enregistrement de SoulForge (corps.json et controle.png, les anciens
// datés à côté), et le oui de Steve retiré quand corps.json est plus récent que lui (copie datée de statut.json).
// Tout se fait sur une COPIE (SOULFORGE_PERSONNAGES dans un dossier temporaire). Lot 4 : les gestes sont ceux de soulforge_lib.py ;
// le lancement d'Unreal est remplacé par les prises d'essai de la bibliothèque : SOULFORGE_SANS_UNREAL (la commande et les arguments
// notés dans un fichier, rien ne démarre) et SOULFORGE_UNREAL_OUVERT (oui/non au lieu de tasklist). Ce test ne lance jamais Unreal
// (le test Unreal est test-lot3-unreal.js).
//   node Tools/Characters/SoulForge/test-lot3.js      (environ une minute : le vérificateur tourne plusieurs fois)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Readable } = require('stream');
const { execFile } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAI = path.join(ENGINE, 'Catalog', 'Characters');
const VRAI_DE = n => ({ Vivian: path.join(VRAI, 'BaseModels', 'Female'), Orlando: path.join(VRAI, 'BaseModels', 'Male') })[n] || path.join(VRAI, 'Cast', n); // migration du 13 déc. 2026
const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-lot3-'));
const COPIE = path.join(RACINE, 'Catalog', 'Characters');
fs.mkdirSync(COPIE, { recursive: true });
for (const n of ['Vivian', 'Orlando']) fs.cpSync(VRAI_DE(n), path.join(COPIE, n), { recursive: true });
process.env.SOULFORGE_PERSONNAGES = COPIE;
process.env.VISIONNEUSE_RACINE = RACINE;
delete process.env.SOULFORGE_ESSAI_UNREAL;
const SANS = path.join(RACINE, 'lancements.jsonl');
process.env.SOULFORGE_SANS_UNREAL = SANS; process.env.SOULFORGE_UNREAL_OUVERT = 'non';

const S = require('./module.js');
const V = path.join(COPIE, 'Vivian');
const instantane = d => { const l = []; const f = (x, r) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name), q = r + '/' + e.name; if (e.isDirectory()) { l.push(q + '/'); f(p, q); } else l.push(q + ':' + fs.statSync(p).size + ':' + fs.statSync(p).mtimeMs); } }; f(d, ''); return l.sort().join('\n'); };
const vrai = () => ['Vivian', 'Orlando'].map(n => instantane(VRAI_DE(n))).join('\n');
const AVANT_VRAI = vrai();
const lire = f => fs.readFileSync(f, 'utf8');
const copies = (d, base, ext) => fs.readdirSync(d).filter(n => new RegExp('^' + base + '\\.\\d{4}-\\d{2}-\\d{2}_\\d{6}(-\\d+)?\\' + ext + '$').test(n)).sort();
const etatDe = (p, cle) => p.etapes.find(x => x.cle === cle).etat;
async function http(methode, sous, corps) {
  const u = new URL('http://x/m/soulforge/api/' + sous);
  const req = Readable.from(corps ? [Buffer.from(JSON.stringify(corps))] : []); req.method = methode;
  return new Promise((ok, ko) => { const res = { writeHead(c) { this.c = c; }, end(t) { ok({ code: this.c, j: JSON.parse(t) }); } }; S.api(req, res, u.pathname.split('/api/')[1], u).catch(ko); });
}
// Le lancement d'Unreal remplacé (prise SOULFORGE_SANS_UNREAL) : chaque ligne du fichier = { commande, cwd, fichier_arguments, arguments }.
const lancements = () => fs.existsSync(SANS) ? lire(SANS).split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l)) : [];
const lances = { get length() { return lancements().length; } }; Object.defineProperty(lances, 'at', { value: i => lancements()[i].arguments });
const oublierLancement = () => fs.rmSync(SANS + '.lancement', { force: true });   // ce que faisait L.dernierLancement = 0
const G = (fonction, entree) => S.geste(fonction, entree);
const etat = async prenom => (await G('etat_personnage', { prenom })).personnage;
const preuves = async (prenom, etape) => (await G('preuves', { prenom, etape })).preuves;
const lib = expr => new Promise((ok, ko) => execFile(S.PYTHON(), ['-B', '-X', 'utf8', '-c', 'import sys, json; sys.path.insert(0, ' + JSON.stringify(__dirname) + '); import soulforge_lib as L; print(json.dumps(L.js(' + expr + '), ensure_ascii=False))'],
  { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6, env: process.env }, (e, stdout, stderr) => { try { ok(JSON.parse(stdout)); } catch (x) { ko(new Error(stderr || x.message)); } }));
const py = s => JSON.stringify(s);
// Un personnage d'essai : le modèle, plus un corps (corps.json) et les photos de Vivian.
async function creer(nom, corpsJson, avecPhotos) {
  await G('creer_personnage', { prenom: nom });
  const d = path.join(COPIE, nom), mh = path.join(d, 'corps', 'MetaHuman');
  fs.mkdirSync(mh, { recursive: true });
  for (const x of fs.readdirSync(mh)) if (x !== '.gitkeep') fs.rmSync(path.join(mh, x));
  if (corpsJson) fs.writeFileSync(path.join(mh, 'corps.json'), JSON.stringify(corpsJson, null, 2) + '\n');
  if (avecPhotos) for (const n of ['pose.png', 'pose_cote.png']) fs.copyFileSync(path.join(V, 'references', n), path.join(d, 'references', n));
  return d;
}

let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
(async () => {
  try {
    // ---- 1. Les refus : rien n'est lancé, rien n'est écrit ----
    const sans = await creer('Sanscorps', null, true);
    const avant1 = instantane(COPIE);
    let h = await http('POST', 'ouvrir', { prenom: 'Sanscorps' });
    assert.deepStrictEqual([h.code, h.j.code], [409, 'corpsAbsent']); assert.match(h.j.erreur, /corps\.json absent.*\/ .*is missing/, 'erreur en français et en anglais');
    await creer('Sansasset', { format: 'corps-metahuman/1', asset: 'x.uasset', asset_unreal: '/Game/Personnages/Rien_Du_Tout/MHC_Rien', preset_depart: 'Vivian', note: '' }, true);
    h = await http('POST', 'ouvrir', { prenom: 'Sansasset' });
    assert.deepStrictEqual([h.code, h.j.code, h.j.vars], [409, 'assetAbsent', { a: '/Game/Personnages/Rien_Du_Tout/MHC_Rien' }]);
    process.env.SOULFORGE_UNREAL_OUVERT = 'oui';
    h = await http('POST', 'ouvrir', { prenom: 'Vivian' });
    assert.deepStrictEqual([h.code, h.j.code], [409, 'unrealDejaOuvert']); assert.match(h.j.erreur, /déjà ouvert.*already open/);
    process.env.SOULFORGE_UNREAL_OUVERT = 'non';
    h = await http('POST', 'ouvrir', { prenom: '../Vivian' }); assert.strictEqual(h.code, 404);
    assert.strictEqual(lances.length, 0, 'aucun lancement après un refus');
    assert.strictEqual(instantane(COPIE).split('\n').filter(l => !/Sansasset|Sanscorps/.test(l)).join('\n'), avant1.split('\n').filter(l => !/Sansasset|Sanscorps/.test(l)).join('\n'));
    cas('refus : corps.json absent, asset absent, Unreal déjà ouvert (409, en français et en anglais), prénom invalide ; rien de lancé');

    // ---- 2. Le lancement : arguments de lancer.ps1, un seul à la fois ----
    h = await http('POST', 'ouvrir', { prenom: 'Vivian' });
    assert.strictEqual(h.code, 200, JSON.stringify(h.j)); assert.strictEqual(h.j.lance, true);
    assert.strictEqual(lances.length, 1);
    assert.deepStrictEqual(lances.at(0), { prenom: 'Vivian', dossier: V, asset_unreal: '/GrokCharacters/BaseModels/Female/MHC_Base_Femme',
      pose: path.join(V, 'references', 'pose.png'), pose_cote: path.join(V, 'references', 'pose_cote.png'), taille_cm: null, sexe: 'femme' });
    const lance0 = lancements()[0], LANCER = lance0.commande[5], PROJET_SF = lance0.commande[7], SCRIPT_CORPS = lance0.commande[9];
    assert.deepStrictEqual(lance0.commande, ['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', LANCER, '-Projet', PROJET_SF, '-Script', 'sf_corps_dossier.py', '-PasserLaMain', '-ArgumentsFichier', lance0.fichier_arguments]);
    assert.strictEqual(lance0.cwd, path.dirname(LANCER)); assert.ok(!fs.existsSync(lance0.fichier_arguments), 'le fichier d\'arguments est effacé (comme lancer.ps1)');
    assert.ok(fs.existsSync(LANCER) && fs.existsSync(PROJET_SF) && fs.existsSync(path.join(path.dirname(LANCER), SCRIPT_CORPS)), 'lancer.ps1, le projet et sf_corps_dossier.py existent');
    assert.strictEqual(await lib('L.fichier_asset("/GrokCharacters/BaseModels/Female/MHC_Base_Femme")'), path.join(ENGINE, 'Catalog', 'Characters', 'Unreal', 'GrokCharacters', 'Content', 'BaseModels', 'Female', 'MHC_Base_Femme.uasset'));
    assert.strictEqual(await lib('L.fichier_asset("/Game/../x")'), null);
    h = await http('POST', 'ouvrir', { prenom: 'Orlando' });
    assert.deepStrictEqual([h.code, h.j.code, lances.length], [409, 'lancementEnCours', 1], 'un double clic pendant le démarrage est refusé');
    oublierLancement();
    h = await http('POST', 'ouvrir', { prenom: 'Orlando' });
    assert.strictEqual(lances.at(1).sexe, 'homme'); assert.strictEqual(lances.at(1).asset_unreal, '/GrokCharacters/BaseModels/Male/MHC_Base_Homme');
    oublierLancement();
    // le code du lancement réel (soulforge_lib.py) : powershell, lancer.ps1 sans fenêtre, -PasserLaMain, le fichier d'arguments
    const src = lire(path.join(__dirname, 'soulforge_lib.py'));
    assert.match(src, /return \["powershell\.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", LANCER, "-Projet", PROJET_SF,\s+"-Script", SCRIPT_CORPS, "-PasserLaMain", "-ArgumentsFichier", fichier_args\]/);
    assert.match(src, /subprocess\.Popen\(cmd, cwd=os\.path\.dirname\(LANCER\)[^)]*creationflags=getattr\(subprocess, "CREATE_NO_WINDOW", 0\)/s);
    cas('lancement : prénom, dossier, asset_unreal, pose.png et pose_cote.png, taille (null : la fiche ne la dit pas), sexe ; lancer.ps1 -PasserLaMain ; un double clic refusé');

    // ---- 3. Taille et sexe de la fiche ----
    const ff = path.join(V, 'fiche.md'), fiche0 = lire(ff);
    assert.strictEqual(await lib('L.taille_fiche(' + py(V) + ')'), null); assert.strictEqual(await lib('L.sexe_fiche(' + py(V) + ')'), 'femme');
    for (const [ligne, attendu] of [['- Taille : 172 cm', 172], ['- Taille : 1,68 m', 168], ['- Hauteur : 181,5 cm', 181.5], ['- Taille : à définir', null], ['- Taille : 9 cm', null]]) {
      fs.writeFileSync(ff, fiche0.replace(/^(- Sexe : femme)/m, '$1\r\n' + ligne));
      assert.strictEqual(await lib('L.taille_fiche(' + py(V) + ')'), attendu, ligne);
    }
    fs.writeFileSync(ff, fiche0.replace(/^(- Sexe : femme)/m, '$1\r\n- Taille : 172 cm'));
    await http('POST', 'ouvrir', { prenom: 'Vivian' }); assert.strictEqual(lances.at(2).taille_cm, 172, 'la taille écrite dans la fiche part avec le lancement');
    oublierLancement(); fs.writeFileSync(ff, fiche0);
    cas('fiche : « Taille : 172 cm », « 1,68 m », « Hauteur : 181,5 cm » lues ; « à définir » ou absurde : null ; sexe femme / homme');

    // ---- 4. SoulForge enregistre (comme EnregistrerDossier) : la page relit la preuve ----
    const mh = path.join(V, 'corps', 'MetaHuman'), fc = path.join(mh, 'corps.json'), ancien = lire(fc);
    let p = await preuves('Vivian', 'corps');
    assert.strictEqual(p.controle, null); assert.deepStrictEqual(p.anciennes, []); assert.strictEqual(p.corps.format, 'corps-metahuman/1');
    const sig0 = (await http('GET', 'suivi?prenom=Vivian')).j.suivi;
    assert.strictEqual(sig0.unreal, false); assert.ok(sig0.corps > 0); assert.strictEqual(sig0.controle, null);
    // Steve valide le corps : le oui garde son instant (vu_le)
    let r = await G('valider', { prenom: 'Vivian', etape: 'corps' });
    assert.strictEqual(etatDe(r.personnage, 'corps'), 'fait');
    let st = JSON.parse(lire(path.join(V, 'statut.json')));
    assert.strictEqual(st.sections.corps.valide, true); assert.ok(Date.parse(st.sections.corps.vu_le) > 0, 'vu_le noté');
    const statutCopies0 = copies(V, 'statut', '.json').length;
    // rien de plus récent : le oui reste
    assert.strictEqual(await lib('L.oublier_oui_corps(' + py(V) + ')'), null); assert.strictEqual(etatDe(await etat('Vivian'), 'corps'), 'fait');
    await new Promise(ok2 => setTimeout(ok2, 1100));
    // ce que fait EnregistrerDossier (C++) : copie datée, nouveau corps.json, controle.png
    fs.copyFileSync(fc, path.join(mh, 'corps.2026-12-12_101500.json'));
    const nouveau = Object.assign(JSON.parse(ancien), { mesures: { Height: 172, 'Across Shoulder': 31.5, Waist: 70, Hip: 101 }, parametrique: true, preset: 'Ada', date: '2026-12-12 10:15', note: 'ajusté par Steve dans SoulForge' });
    fs.writeFileSync(fc, JSON.stringify(nouveau, null, 2) + '\r\n');
    fs.copyFileSync(path.join(V, 'references', 'pose.png'), path.join(mh, 'controle.png'));
    fs.copyFileSync(path.join(V, 'references', 'visage.png'), path.join(mh, 'controle.2026-12-12_101500.png'));
    const sig1 = (await http('GET', 'suivi?prenom=Vivian')).j.suivi;
    assert.ok(sig1.corps > sig0.corps && sig1.controle > 0, 'le suivi voit le nouveau corps.json et controle.png');
    h = await http('GET', 'preuves?prenom=Vivian&etape=corps'); p = h.j.preuves;
    assert.ok(p.retrait && /^statut\.\d{4}-\d{2}-\d{2}_\d{6}(-\d+)?\.json$/.test(p.retrait.copie), 'le oui est retiré, avec une copie datée de statut.json');
    assert.strictEqual(p.controle, 'Catalog/Characters/Vivian/corps/MetaHuman/controle.png');
    assert.strictEqual(p.pose, 'Catalog/Characters/Vivian/references/pose.png');
    assert.deepStrictEqual(p.anciennes, ['controle.2026-12-12_101500.png']);
    assert.deepStrictEqual(p.corps.mesures, nouveau.mesures); assert.strictEqual(p.corps.preset, 'Ada'); assert.strictEqual(p.corps.note, 'ajusté par Steve dans SoulForge');
    assert.deepStrictEqual(p.oui, { valide: false, par: null, date: null, note: '' });
    st = JSON.parse(lire(path.join(V, 'statut.json')));
    assert.deepStrictEqual(st.sections.corps, { valide: false, par: null, date: null, note: '' }, 'valide=false, par=null, date=null ; vu_le effacé');
    assert.strictEqual(copies(V, 'statut', '.json').length, statutCopies0 + 1);
    assert.strictEqual(lire(path.join(V, p.retrait.copie)).includes('"vu_le"'), true, 'la copie garde le oui retiré');
    assert.strictEqual(etatDe(await etat('Vivian'), 'corps'), 'valide', 'le vérificateur relit le nouveau corps.json : valide, attend le oui');
    assert.strictEqual(await lib('L.oublier_oui_corps(' + py(V) + ')'), null, 'rien à retirer une seconde fois');
    // Steve revalide ce qu'il a vu : le oui tient
    r = await G('valider', { prenom: 'Vivian', etape: 'corps' }); assert.strictEqual(etatDe(r.personnage, 'corps'), 'fait');
    assert.strictEqual((await preuves('Vivian', 'corps')).retrait, null);
    cas('après un enregistrement de SoulForge : suivi qui change, preuve relue (pose.png et controle.png, mesures, preset, note, anciennes datées), oui retiré par la bibliothèque (copie datée de statut.json), puis revalidé');

    // ---- 5. Un oui d'avant le lot 3 (sans vu_le) : retiré si corps.json est d'un jour plus récent, gardé sinon ----
    st = JSON.parse(lire(path.join(V, 'statut.json'))); delete st.sections.corps.vu_le; st.sections.corps.date = '2026-12-01';
    fs.writeFileSync(path.join(V, 'statut.json'), JSON.stringify(st, null, 2) + '\n');
    assert.ok(await lib('L.oublier_oui_corps(' + py(V) + ')'), 'oui du 1er déc., corps.json d\'aujourd\'hui : retiré');
    st = JSON.parse(lire(path.join(V, 'statut.json'))); Object.assign(st.sections.corps, { valide: true, par: 'Steve', date: '2099-01-01' });
    fs.writeFileSync(path.join(V, 'statut.json'), JSON.stringify(st, null, 2) + '\n');
    assert.strictEqual(await lib('L.oublier_oui_corps(' + py(V) + ')'), null, 'oui daté après corps.json : gardé');
    cas('oui sans vu_le (d\'avant le lot 3) : comparé au jour près');

    // ---- 6. La page : le bouton, le suivi, les textes dans les deux langues ----
    const page = lire(path.join(__dirname, 'page.html'));
    for (const k of ['ouvrirSF', 'ouvreSF', 'sfOuvert', 'nouveauCorps', 'ouiRetireCorps', 'controle', 'corpsAbsent', 'assetAbsent', 'unrealDejaOuvert', 'lancementEnCours'])
      assert.strictEqual((page.match(new RegExp('\\b' + k + ': \'', 'g')) || []).length, 2, k + ' en français et en anglais');
    assert.match(page, /appel\('api\/ouvrir', \{ prenom \}\)/); assert.match(page, /'api\/suivi\?prenom='/); assert.match(page, /Unreal s’ouvre, ça prend une minute/);
    cas('page : bouton « Ouvrir dans SoulForge » (api/ouvrir), suivi du dossier (api/suivi), textes en français et en anglais');

    assert.strictEqual(vrai(), AVANT_VRAI, 'les vrais Vivian et Orlando n\'ont pas bougé');
    cas('les vrais dossiers Vivian et Orlando ne sont pas modifiés');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally {
    try { fs.rmSync(RACINE, { recursive: true, force: true }); } catch (e) { /* */ }
    if (!process.exitCode) console.log('\n' + ok + ' cas ok');
  }
})();
