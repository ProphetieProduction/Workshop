// Test du lot 2 de SoulForge (brief du 12 déc. 2026, BRIEF-LOT2-VALIDATION.md) : ordre des étapes, fiche et stats enregistrées avec copie datée
// et relues par le vérificateur, « Je valide » et « Retirer mon oui » dans statut.json, refus de valider une étape qui n'est pas valide,
// section visage du vérificateur, sortie texte des sections existantes inchangée.
// Lot 4 : les gestes sont ceux de soulforge_lib.py (par le module, comme la page) ; plus de dossier modèle.
// Tout ce qui écrit se fait sur une COPIE de Vivian et Orlando dans un dossier temporaire (SOULFORGE_PERSONNAGES) ; le vrai dossier est seulement lu.
// Le vérificateur tourne avec le Python d'Unreal 5.9 (environ 10 s par passage) : compter deux à trois minutes.
//   node Tools/Characters/SoulForge/test-lot2.js
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { execFile } = require('child_process');
const { Readable } = require('stream');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const VRAI = path.join(ENGINE, 'Catalog', 'Characters');
const VRAI_DE = n => ({ Vivian: path.join(VRAI, 'BaseModels', 'Female'), Orlando: path.join(VRAI, 'BaseModels', 'Male') })[n] || path.join(VRAI, 'Cast', n); // migration du 13 déc. 2026
const RACINE = fs.mkdtempSync(path.join(os.tmpdir(), 'soulforge-lot2-'));
const COPIE = path.join(RACINE, 'Catalog', 'Characters');
fs.mkdirSync(COPIE, { recursive: true });
for (const n of ['Vivian', 'Orlando']) fs.cpSync(VRAI_DE(n), path.join(COPIE, n), { recursive: true });
process.env.SOULFORGE_PERSONNAGES = COPIE;
process.env.VISIONNEUSE_RACINE = RACINE;

const S = require('./module.js');
const VERIFICATEUR = path.join(ENGINE, 'Catalog', 'Characters', 'verifier_personnage.py');
const G = (fonction, entree) => S.geste(fonction, entree);
const sansOk = o => { const r = Object.assign({}, o); delete r.ok; return r; };
const etat = async prenom => (await G('etat_personnage', { prenom })).personnage;
const enrFiche = async b => sansOk(await G('enregistrer_fiche', b)), enrStats = async b => sansOk(await G('enregistrer_stats', b));
const valider = async b => G('valider', b), retirer = async b => G('retirer_oui', b), preuves = async (prenom, etape) => (await G('preuves', { prenom, etape })).preuves;
const V = path.join(COPIE, 'Vivian'), O = path.join(COPIE, 'Orlando');
const instantane = d => { const l = []; const f = (x, r) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) { const p = path.join(x, e.name), q = r + '/' + e.name; if (e.isDirectory()) { l.push(q + '/'); f(p, q); } else l.push(q + ':' + fs.statSync(p).size + ':' + fs.statSync(p).mtimeMs); } }; f(d, ''); return l.sort().join('\n'); };
const vrai = () => ['Vivian', 'Orlando'].map(n => instantane(VRAI_DE(n))).join('\n');
const AVANT_VRAI = vrai();
const python = (args) => new Promise(ok => execFile(S.PYTHON(), ['-B', '-X', 'utf8', VERIFICATEUR, ...args], { cwd: ENGINE, encoding: 'utf8', windowsHide: true, maxBuffer: 4e6 },
  (e, stdout) => ok({ code: e ? e.code : 0, sortie: stdout })));
const verifJson = async d => JSON.parse((await python(['--json', d])).sortie);
const lire = f => fs.readFileSync(f, 'utf8');
const copies = (d, base, ext) => fs.readdirSync(d).filter(n => new RegExp('^' + base + '\\.\\d{4}-\\d{2}-\\d{2}_\\d{6}(-\\d+)?\\' + ext + '$').test(n)).sort();
const aujourdhui = (() => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); })();
const etatDe = (p, cle) => p.etapes.find(x => x.cle === cle).etat;
// Appel HTTP simulé de l'API du module (même chemin que le serveur du Workshop) : rend { code, j }.
async function http(methode, sous, corps) {
  const u = new URL('http://x/m/soulforge/api/' + sous);
  const req = Readable.from(corps ? [Buffer.from(JSON.stringify(corps))] : []); req.method = methode;
  return new Promise((ok, ko) => {
    const res = { writeHead(c) { this.c = c; }, end(t) { ok({ code: this.c, j: JSON.parse(t) }); } };
    S.api(req, res, u.pathname.split('/api/')[1], u).catch(ko);
  });
}

let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
(async () => {
  try {
    // ---- 1. L'ordre des étapes, dans le module et dans la page ----
    const ORDRE = ['fiche', 'stats', 'references', 'corps', 'visage', 'tenue', 'animations', 'voix'];
    const STRUCT = await G('structure');
    assert.deepStrictEqual(STRUCT.etapes_page, ORDRE, 'ordre de la bibliothèque');
    const page = lire(path.join(__dirname, 'page.html')), m = /const ORDRE = (\[[^\]]+\]);/.exec(page);
    assert.deepStrictEqual(JSON.parse(m[1].replace(/'/g, '"')), ORDRE, 'ORDRE de page.html');
    const eV = await etat('Vivian');
    assert.deepStrictEqual(eV.etapes.map(x => x.cle), ORDRE);
    assert.deepStrictEqual(eV.etapes.map(x => x.etat), ['a_faire', 'valide', 'valide', 'valide', 'valide', 'valide', 'valide', 'sautee'], 'état réel de Vivian');
    cas('ordre des étapes : fiche, stats, références, corps, visage et coiffure, tenue, animations, voix (module, page, état de Vivian)');

    // ---- 2. La fiche : découpée, recomposée à l'identique, enregistrée avec copie datée, relue par le vérificateur ----
    const ficheV = path.join(V, 'fiche.md'), brutF = lire(ficheV);
    const lf = await G('lire_fiche', { prenom: 'Vivian' }), champs = lf.fiche.sections.flatMap(s => s.elements.filter(e => e.type === 'champ'));
    const classe = c => champs.find(x => x.cle === c).classe;
    assert.strictEqual(classe('Origine'), 'obligatoire'); assert.strictEqual(classe('Histoire'), 'obligatoire'); assert.strictEqual(classe('Place dans le monde'), 'obligatoire');
    assert.strictEqual(classe('Surnoms'), 'facultatif'); assert.strictEqual(classe('Visage de face'), 'renvoi');
    assert.strictEqual(champs.filter(c => c.classe === 'obligatoire').length, 25, 'les 25 champs obligatoires de la section 3.2');
    assert.deepStrictEqual(lf.fiche.sections.slice(1).map(s => s.titre.replace(/^\d+\.\s+/, '')).slice(0, 3), ['Identité', 'Apparence', 'Stats']);
    assert.match(lf.problemes.join(' '), /Origine, Place dans le monde, Histoire/);
    // Recomposition (la même que la page) : lignes d'origine sauf les valeurs changées.
    const recomposer = (secs, change) => { const out = []; for (const s of secs) { if (s.titre !== null) out.push(s.titre); for (const e of s.elements) {
      if (e.type === 'texte') out.push(...e.lignes); else { const v = change && e.cle in change ? change[e.cle] : e.valeur; out.push(v === e.valeur ? e.prefixe + e.valeur : v ? (/\s$/.test(e.prefixe) ? e.prefixe : e.prefixe + ' ') + v : e.prefixe.replace(/\s+$/, '')); } } } return out.join('\n'); };
    assert.strictEqual(recomposer(lf.fiche.sections), brutF.replace(/^﻿/, '').replace(/\r\n/g, '\n'), 'découpe puis recomposition = fichier d\'origine');
    assert.deepStrictEqual(await enrFiche({ prenom: 'Vivian', version: lf.fiche.version, texte: recomposer(lf.fiche.sections) }), { copie: null, version: lf.fiche.version, inchange: true }, 'rien de changé : rien d\'écrit');
    assert.deepStrictEqual(copies(V, 'fiche', '.md'), []);
    // Steve remplit Origine (texte d'essai du test) et vide Histoire : la page écrit exactement ça, jamais « à définir ».
    const r1 = await enrFiche({ prenom: 'Vivian', version: lf.fiche.version, texte: recomposer(lf.fiche.sections, { 'Origine': 'texte d\'essai du test', 'Histoire': '' }) });
    assert.deepStrictEqual(copies(V, 'fiche', '.md'), [r1.copie], 'une copie datée fiche.AAAA-MM-JJ_HHMMSS.md');
    assert.strictEqual(lire(path.join(V, r1.copie)), brutF, 'la copie est l\'ancienne fiche, octet pour octet');
    const apresF = lire(ficheV), la = apresF.split('\r\n'), lb = brutF.split('\r\n');
    assert.ok(apresF.includes('\r\n') && !/[^\r]\n/.test(apresF), 'fins de ligne CRLF gardées');
    assert.strictEqual(la.length, lb.length);
    assert.deepStrictEqual(la.map((l, i) => l === lb[i] ? null : [lb[i], l]).filter(Boolean),
      [['- Origine : à définir (Livre de lore)', '- Origine : texte d\'essai du test'], ['- Histoire : à définir (Livre de lore)', '- Histoire :']], 'seules les deux lignes tapées changent');
    let j = await verifJson(V);
    assert.deepStrictEqual(j.sections.fiche.problemes, ['2 champ(s) obligatoire(s) vide(s) ou « à définir » : Place dans le monde, Histoire'], 'le vérificateur relit la fiche enregistrée');
    // Version périmée : refus 409, rien d'écrit.
    const avant409 = instantane(V);
    await assert.rejects(enrFiche({ prenom: 'Vivian', version: lf.fiche.version, texte: 'x' }), e => e.statut === 409 && e.code === 'aChange');
    assert.strictEqual(instantane(V), avant409);
    cas('fiche : champs obligatoires marqués (25), recomposition identique, enregistrement avec copie datée (CRLF gardé, seules les lignes tapées changent), relue par le vérificateur ; 409 si elle a changé');

    // ---- 3. Les stats : même format, copie datée, relues par le vérificateur ----
    const statsV = path.join(V, 'stats.json'), brutS = lire(statsV), ls = await G('lire_stats', { prenom: 'Vivian' });
    assert.deepStrictEqual(ls.problemes, []);
    assert.strictEqual((await enrStats({ prenom: 'Vivian', version: ls.stats.version, donnees: ls.stats.donnees })).inchange, true, 'mêmes données : même texte, rien d\'écrit');
    const d2 = structuredClone(ls.stats.donnees); d2.attributs.Force = 3; d2.competences_actives.push({ nom: 'athlétisme', niveau: 2, specialisation: null, pourquoi: '' });
    const r2 = await enrStats({ prenom: 'Vivian', version: ls.stats.version, donnees: d2 });
    assert.deepStrictEqual(copies(V, 'stats', '.json'), [r2.copie]); assert.strictEqual(lire(path.join(V, r2.copie)), brutS);
    const lf_ = x => x.replace(/\r\n/g, '\n'); assert.strictEqual(lire(statsV).includes('\r\n'), brutS.includes('\r\n'), 'fins de ligne gardées');
    assert.strictEqual(lf_(lire(statsV)), lf_(brutS).replace('"Force": 2,', '"Force": 3,').replace(/("pourquoi": "elle sait se dégager, pas se battre"\n    \})/, '$1,\n    {\n      "nom": "athlétisme",\n      "niveau": 2,\n      "specialisation": null,\n      "pourquoi": ""\n    }'), 'même format (JSON indenté de 2), seules les valeurs changées bougent');
    j = await verifJson(V); assert.strictEqual(j.sections.stats.valide, true, 'le vérificateur relit les stats : valides');
    const ls2 = await G('lire_stats', { prenom: 'Vivian' }), d3 = structuredClone(ls2.stats.donnees); d3.attributs.Force = 9;
    const r3 = await enrStats({ prenom: 'Vivian', version: ls2.stats.version, donnees: d3 });
    j = await verifJson(V); assert.deepStrictEqual(j.sections.stats.problemes, ['attribut Force = 9 hors échelle 1 à 6 (humain, règles 2.2 et 2.5)']);
    await enrStats({ prenom: 'Vivian', version: r3.version, donnees: d2 }); // on revient à des stats valides pour la suite
    assert.strictEqual(copies(V, 'stats', '.json').length, 3, 'une copie par enregistrement, rien ne s\'efface');
    await assert.rejects(enrStats({ prenom: 'Vivian', version: r3.version, donnees: [] }), e => e.code === 'statsObjet');
    cas('stats : même format, copie datée à chaque enregistrement, relues par le vérificateur (valides, puis Force 9 refusée) ; un tableau est refusé');

    // ---- 4. Je valide et Retirer mon oui ----
    const statutV = path.join(V, 'statut.json'), brutSt = lire(statutV);
    let r = await valider({ prenom: 'Vivian', etape: 'stats' });
    assert.deepStrictEqual(copies(V, 'statut', '.json'), [r.copie]); assert.strictEqual(lire(path.join(V, r.copie)), brutSt);
    let st = JSON.parse(lire(statutV)), st0 = JSON.parse(brutSt);
    assert.deepStrictEqual(st.sections.stats, { valide: true, par: 'Steve', date: aujourdhui, note: '' });
    st0.sections.stats = st.sections.stats; assert.deepStrictEqual(st, st0, 'les autres champs de statut.json sont gardés');
    assert.strictEqual(etatDe(r.personnage, 'stats'), 'fait'); assert.strictEqual(r.personnage.progression.fait, 1);
    j = await verifJson(V); assert.strictEqual(j.sections.stats.validee_par_steve, true, 'le vérificateur reconnaît le oui');
    const t = await python([V]); assert.ok(t.sortie.split(/\r?\n/).includes('Stats        oui       oui     oui'), 'sortie texte : Stats validée par Steve');
    assert.ok(!/stats validée sans date|pas par Steve/.test(t.sortie));
    st.sections.stats.note = 'note de Steve'; fs.writeFileSync(statutV, JSON.stringify(st, null, 2) + '\n');
    r = await retirer({ prenom: 'Vivian', etape: 'stats' });
    st = JSON.parse(lire(statutV));
    assert.deepStrictEqual(st.sections.stats, { valide: false, par: null, date: null, note: 'note de Steve' }, 'Retirer mon oui : valide=false, par=null, date=null, la note reste');
    assert.strictEqual(etatDe(r.personnage, 'stats'), 'valide'); assert.strictEqual(copies(V, 'statut', '.json').length, 2);
    j = await verifJson(V); assert.strictEqual(j.sections.stats.validee_par_steve, false);
    cas('« Je valide » : valide=true, par=Steve, date du jour, autres champs gardés, copie datée, reconnu par le vérificateur ; « Retirer mon oui » remet false/null/null');

    // ---- 5. Refus ----
    const avantRefus = instantane(V);
    await assert.rejects(valider({ prenom: 'Vivian', etape: 'fiche' }), e => e.statut === 409 && e.code === 'pasValide');
    await assert.rejects(valider({ prenom: 'Vivian', etape: 'voix' }), e => e.statut === 400 && e.code === 'nonValidable');
    await assert.rejects(valider({ prenom: 'Vivian', etape: '../x' }), e => e.code === 'nonValidable');
    await assert.rejects(retirer({ prenom: 'Vivian', etape: 'tenue' }), e => e.statut === 409 && e.code === 'pasFaite');
    await assert.rejects(valider({ prenom: '../Vivian', etape: 'stats' }), e => e.statut === 404);
    let h = await http('POST', 'valider', { prenom: 'Vivian', etape: 'fiche' });
    assert.strictEqual(h.code, 409); assert.strictEqual(h.j.code, 'pasValide'); assert.match(h.j.erreur, /pas valide/);
    h = await http('POST', 'nouveau', { prenom: 'vivian' }); assert.deepStrictEqual([h.code, h.j.code, h.j.vars], [400, 'prenomExiste', { p: 'Vivian' }], 'refus de Nouveau avec son code, pour la langue de la page');
    assert.strictEqual(instantane(V), avantRefus, 'aucune écriture après un refus');
    await valider({ prenom: 'Vivian', etape: 'tenue' });
    await assert.rejects(valider({ prenom: 'Vivian', etape: 'tenue' }), e => e.code === 'dejaValidee');
    cas('refus : étape pas valide (fiche), voix, étape inconnue, retrait sans oui, déjà validée ; codes envoyés par l\'API ; rien d\'écrit');

    // ---- 6. La section visage : vérificateur, statut.json du code, bouton ----
    const modele = STRUCT.formats['statut.json'];
    assert.deepStrictEqual(modele.sections.visage, { valide: false, par: null, date: null, note: '' }, 'le statut.json fabriqué par le code a la section visage');
    assert.ok(STRUCT.sections_statut.includes('visage'), 'visage dans les sections de statut.json (vérificateur)');
    const jO = await verifJson(O);
    assert.deepStrictEqual(jO.sections.visage, { nom: 'Visage', presente: true, valide: true, validee_par_steve: false, problemes: [], infos: [] });
    assert.ok(jO.infos.includes('statut.json : section visage absente'), 'un statut.json sans visage se lit comme non validée');
    assert.ok(!('visage' in JSON.parse(lire(path.join(O, 'statut.json'))).sections));
    r = await valider({ prenom: 'Orlando', etape: 'visage' });
    assert.deepStrictEqual(JSON.parse(lire(path.join(O, 'statut.json'))).sections.visage, { valide: true, par: 'Steve', date: aujourdhui, note: '' }, 'le bouton ajoute la section');
    assert.strictEqual(etatDe(r.personnage, 'visage'), 'fait');
    const pv = await preuves('Orlando', 'visage'); assert.strictEqual(pv.visage, 'Catalog/Characters/Orlando/references/visage.png'); assert.ok(pv.coiffure && pv.coiffure.nom); assert.deepStrictEqual(pv.oui, { valide: true, par: 'Steve', date: aujourdhui, note: '' });
    j = await verifJson(O); assert.strictEqual(j.sections.visage.validee_par_steve, true); assert.strictEqual(j.valide_complet, false);
    // Sans visage.png puis sans coiffure : la section n'est plus valide.
    fs.renameSync(path.join(O, 'references', 'visage.png'), path.join(RACINE, 'visage-mis-de-cote.png'));
    const tO = path.join(O, 'tenue.json'), tenue = JSON.parse(lire(tO)); tenue.coiffure = { nom: null, garde_robe: null, lien: null }; fs.writeFileSync(tO, JSON.stringify(tenue));
    j = await verifJson(O); assert.deepStrictEqual(j.sections.visage.problemes, ['references/visage.png absent', 'coiffure absente de tenue.json']); assert.strictEqual(j.sections.visage.valide, false);
    assert.strictEqual(etatDe(await etat('Orlando'), 'visage'), 'a_faire', 'validée par Steve mais plus valide : à faire');
    // La sortie texte gagne une ligne Visage, en dernier.
    const tt = (await python([O])).sortie.split(/\r?\n/);
    assert.strictEqual(tt[11], 'Visage       non       non     oui');
    assert.ok(tt.includes('  - Visage : references/visage.png absent') && tt.includes('  - Visage : coiffure absente de tenue.json'));
    cas('section visage : statut.json du code (lot 4), verifier --json (sections.visage) et texte (ligne Visage), statut sans visage = non validée, le bouton l\'ajoute, invalide sans visage.png ni coiffure');

    // ---- 7. La sortie texte des sections existantes ne change pas (état réel d'Orlando, relevé avant le lot 2) ----
    fs.rmSync(O, { recursive: true, force: true }); fs.cpSync(VRAI_DE('Orlando'), O, { recursive: true });
    // Donnée d'essai (13 déc. 2026) : la voix vivante d'Orlando vit sous Voices/Cast et change ; le doublon porte sa propre voix, sans échantillon, comme à l'époque du relevé.
    fs.mkdirSync(path.join(O, 'voix'), { recursive: true });
    fs.writeFileSync(path.join(O, 'voix', 'voix.json'), JSON.stringify({ format: 'voix-personnage/1', modele: 'Catalog/Characters/Voices/Base/VM-H35-RAUQUE-02', reglages: { hauteur_demi_tons: 0, vitesse: 1.0, effet: 'aucun', jeu: 'à définir' }, echantillons: [], statut: 'proposition' }));
    const to = (await python([O])).sortie.split(/\r?\n/);
    assert.deepStrictEqual(to.slice(1, 11), [
      'Section      Présente  Valide  Validée par Steve', '-'.repeat(52),
      'Accueil      oui       oui     sans objet', 'Fiche        oui       non     non', 'Stats        oui       oui     non', 'Références   oui       oui     non',
      'Voix         oui       non     non', 'Tenue        oui       oui     non', 'Animations   oui       oui     non', 'Corps        oui       oui     non']);
    assert.strictEqual(to[11], 'Visage       oui       oui     non');
    const det = to.slice(to.indexOf('Détail :') + 1).filter(l => l.startsWith('  - '));
    assert.deepStrictEqual(det.filter(l => /visage/i.test(l)), ['  - statut.json : section visage absente'], 'la seule ligne de détail nouvelle');
    assert.match(to.find(l => l.startsWith('Résultat')), /^Résultat : pas validé\. Sections valides qui attendent le oui de Steve : Stats, Références, Tenue, Animations, Corps, Visage\.$/);
    cas('sortie texte : les lignes des sections existantes sont celles d\'avant le lot 2 ; seules s\'ajoutent la ligne Visage et son info');

    // ---- 8. Preuves ----
    const pr = await preuves('Vivian', 'references'); assert.deepStrictEqual(pr.images.map(x => x.nom), ['visage.png', 'pose.png', 'pose_cote.png']);
    const pa = await preuves('Vivian', 'animations'); assert.strictEqual(pa.video, 'Catalog/Characters/Vivian/animations/Vivian_animations_defaut_v3.mp4'); assert.strictEqual(pa.images.length, 5);
    const pc = await preuves('Vivian', 'corps'); assert.strictEqual(pc.corps.format, 'corps-metahuman/1'); assert.strictEqual(pc.pose, 'Catalog/Characters/Vivian/references/pose.png');
    assert.strictEqual((await preuves('Vivian', 'tenue')).tenue.amovible, true);
    await assert.rejects(preuves('Vivian', 'rien'), e => e.code === 'etapeInconnue');
    cas('preuves : références (visage, pose, extras), corps.json et pose, tenue.json, vidéo v3 et ses images');

    assert.strictEqual(vrai(), AVANT_VRAI, 'les vrais Vivian et Orlando n\'ont pas bougé');
    cas('les vrais dossiers Vivian et Orlando ne sont pas modifiés');
  } catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
  finally {
    try { fs.rmSync(RACINE, { recursive: true, force: true }); } catch (e) { /* */ }
    if (!process.exitCode) console.log('\n' + ok + ' cas ok');
  }
})();
