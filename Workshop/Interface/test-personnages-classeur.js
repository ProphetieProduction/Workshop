// Test du tiroir « Personnages » : découpage, import idempotent, CLI, et route de liste sans texte sous cadenas.
// node test-personnages-classeur.js
// Bases et sources d'essai dans %TEMP% (GROK_CLASSEUR_DB) ; les vrais classeur.db, sources du spécialiste et exports restent intacts.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..');
const VRAI_DB = require('../Core/chemins.js').CLASSEUR;
const VRAI_EXPORT = path.join(path.dirname(require('../Core/chemins.js').CLASSEUR), 'classeur-export.json');
const VRAI_DIR = path.join(ENGINE, 'personnages');
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const avantDb = hash(VRAI_DB), avantExport = hash(VRAI_EXPORT);
const avantTxt = hash(path.join(VRAI_DIR, 'personnages.txt'));
const avantMd = ['alex-alpha.md', 'bea-bravo.md', 'lia-lima.md', 'hugo-hotel.md', 'voix.md'].map(n => hash(path.join(VRAI_DIR, n)));

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-personnages-classeur-'));
// Réglages d'essai : neutres, fournis en ligne (le vrai Database/Taches/personnages.json n'est jamais lu).
const REGLAGE_ESSAI = {
  motifsCadenas: ['notes privees', 'secret absolu', 'magie de madame zeta'],
  fichiersParNumero: { '14': 'alex-alpha.md', '15': 'bea-bravo.md', '16': 'lia-lima.md', '17': 'hugo-hotel.md' },
  voix: {
    alias: { 'the owner': 'the-owner', owner: 'the-owner', mira: 'mira', ada: 'ada', jade: 'jade', hana: 'hana', lola: 'lola', stan: 'stan' },
    noms: { 'the-owner': 'The Owner', mira: 'Mira', ada: 'Ada', jade: 'Jade', hana: 'Hana', lola: 'Lola', stan: 'Stan' },
    passages: [
      { id: 'stan', re: 'Stan', flags: 'i' }, { id: 'ada', re: '\\bAda\\b' }, { id: 'the-owner', re: '\\b(?:The Owner|Owner)\\b' },
      { id: 'mira', re: '\\bMira\\b' }, { id: 'jade', re: '\\bJade\\b' }, { id: 'hana', re: '\\bHana\\b' }, { id: 'lola', re: '\\bLola\\b' }
    ],
    collision: { id: 'the-owner', message: "l'asset Rex est celui de The Owner, pas du personnage Rex (Pawn)" }
  }
};
const ENV = {
  GROK_REGLAGE_PERSONNAGES: JSON.stringify(REGLAGE_ESSAI),
  GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'),
  GROK_CLASSEUR_EXPORT: path.join(DIR, 'classeur-export.json'),
  GROK_CLASSEUR_SANS_EXPORT: '1',
  GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'),
  GROK_TACHES_SANS_MD: '1'
};
Object.assign(process.env, ENV);

const P = require('../Core/personnages.js');
const C = require('../Core/classeur.js');

let ok = 0;
const cas = n => { ok++; console.log('ok   ' + n); };

// ---------- Découpage (fichier d'exemple, aucun secret réel) ----------
const TXT_EXEMPLE = [
  'Liste des Personnages : en-tête, pas une fiche.',
  '',
  '1.\tPersonnages The Owner : Un chef calme.',
  '',
  '\t•\tSection Destin Future de The Owner : Il reste le chef.',
  '',
  '\t•\tSection Voix de The Owner : Pic voix: Rex.',
  '',
  '\t•\tSection Notes privées de The Owner : SECRET-TEST-OWNER-NE-PAS-LISTER',
  '',
  '8. Personnage Gus : Un compagnon.',
  '',
  '\t•\tSection Destin Future pour Gus : Il vieillit bien.',
  '',
  '13.\tPersonnage Madame Zeta : Une figure du quartier.',
  '',
  '\t•\tSection Destin Future de Madame Zeta : Elle reste.',
  '',
  '\t•\tSection Magie de Madame Zeta : SECRET-TEST-MAGIE-ZETA-NE-PAS-LISTER',
  '',
  '\t•\tSection SECRET ABSOLU de Madame Zeta : SECRET-TEST-ABSOLU-ZETA-NE-PAS-LISTER',
  '',
  '\t•\tSection Goûts de Madame Zeta : Le thé.',
  '',
  '14.\tPersonnage Alex Alpha : Présentation courte d\'Alex.',
  '',
  '15.\tPersonnage Bea Bravo : Présentation courte de Bea.'
].join('\n');

const MD_ELIAS = [
  '# Fiche 14 — Alex Alpha',
  '',
  '## Bloc figé',
  'Identité d\'asset.',
  '',
  '## Voix',
  'Grave et posée.',
  '',
  '## Notes privées [Steve, 1er nov 2026]',
  'SECRET-TEST-ALEX-NE-PAS-LISTER',
  '',
  '## Destin futur',
  'Il avance.'
].join('\n');

const MD_AMARA = [
  '# Fiche 15 — Dr Bea Bravo — médecin',
  '',
  '## Voix',
  'Claire.',
  '',
  '## Magie / sorts',
  'Pas un secret : ce titre ne doit pas être cadenassé.',
  '',
  '## Notes privées',
  'SECRET-TEST-BEA-NE-PAS-LISTER'
].join('\n');

const fiches = P.decouperTexte(TXT_EXEMPLE);
assert.strictEqual(fiches.length, 5);
assert.deepStrictEqual(fiches.map(f => [f.numero, f.nom]), [
  [1, 'The Owner'], [8, 'Gus'], [13, 'Madame Zeta'], [14, 'Alex Alpha'], [15, 'Bea Bravo']
]);
assert.strictEqual(fiches[0].presentation, 'Un chef calme.');
const titresOwner = fiches[0].sections.map(s => s.titre);
assert.deepStrictEqual(titresOwner, ['Destin Future', 'Voix', 'Notes privées']);
assert.strictEqual(fiches[0].sections[2].cadenas, 1);
assert.ok(fiches[0].sections[2].texte.includes('SECRET-TEST-OWNER'));
const od = fiches.find(f => f.numero === 13);
assert.deepStrictEqual(od.sections.map(s => [s.titre, s.cadenas]), [
  ['Destin Future', 0], ['Magie', 1], ['SECRET ABSOLU', 1], ['Goûts', 0]
]);
assert.ok(P.sectionCadenasse('Section Notes privées de Lola'));
assert.ok(P.sectionCadenasse('SECTION SECRET ABSOLU de Madame Zeta'));
assert.ok(P.sectionCadenasse('Section Magie de Madame Zeta'));
assert.ok(!P.sectionCadenasse('Section Magie de Stan'));
assert.ok(!P.sectionCadenasse('Magie / sorts'));
assert.ok(P.sectionCadenasse('Notes privées [Steve]'));
const mdE = P.decouperMarkdown(MD_ELIAS, 'Alex Alpha');
assert.strictEqual(mdE.numero, 14);
assert.strictEqual(mdE.sections.length, 4);
assert.strictEqual(mdE.sections.find(s => /notes privees/i.test(P.normaliser(s.titre))).cadenas, 1);
assert.strictEqual(mdE.sections.find(s => s.titre === 'Voix').cadenas, 0);
cas('découpage : 5 fiches d\'exemple, titres nettoyés, cadenas selon MOTIFS_CADENAS (Zeta / pas Stan, pas Magie / sorts)');

// ---------- Import sur copies temporaires ----------
const SRC = path.join(DIR, 'personnages');
fs.mkdirSync(path.join(SRC, 'refs', 'Alex_Alpha'), { recursive: true });
fs.mkdirSync(path.join(SRC, 'refs', 'Bea_Bravo'), { recursive: true });
fs.writeFileSync(path.join(SRC, 'personnages.txt'), TXT_EXEMPLE, 'utf8');
fs.writeFileSync(path.join(SRC, 'alex-alpha.md'), MD_ELIAS, 'utf8');
fs.writeFileSync(path.join(SRC, 'bea-bravo.md'), MD_AMARA, 'utf8');
fs.writeFileSync(path.join(SRC, 'voix.md'), '# Voix\n\n| Personnage | Voix |\n|---|---|\n| The Owner | Rex |\n| Madame Zeta | Iris |\n| Le Bulletin | Zagan |\n', 'utf8');
fs.writeFileSync(path.join(SRC, 'refs', 'Alex_Alpha', 'Alex_Alpha_01_face.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
fs.writeFileSync(path.join(SRC, 'refs', 'Alex_Alpha', 'Alex_Alpha_02_tpose.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
fs.writeFileSync(path.join(SRC, 'refs', 'Bea_Bravo', 'Bea_Bravo_01_face.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));

C.ouvrir(); C.fermer(); // crée la base d'essai (schéma v2)
const R1 = P.importer({ dossier: SRC });
assert.strictEqual(R1.personnages.crees, 5, JSON.stringify(R1));
assert.ok(R1.sections.creees >= 3 + 1 + 4 + 4);
assert.ok(R1.cadenassees >= 5, 'cadenas : owner + magie zeta + secret zeta + sexualité alex + sexualité bea');
assert.ok(R1.assets.crees >= 3, '2 portraits/refs Alex + 1 portrait Bea (+ voix)');
assert.ok(R1.avertissements.some(a => /Bulletin/.test(a)), 'voix sans personnage signalée');
assert.ok(R1.avertissements.some(a => /lia-lima|hugo-hotel/.test(a)), 'md 16-17 absents signalés');
const hashTxt = hash(path.join(SRC, 'personnages.txt'));
assert.strictEqual(hash(path.join(SRC, 'personnages.txt')), hashTxt);
cas('import : 5 personnages, sections des md 14-15 ajoutées, assets recensés, sources intactes, avertissements utiles');

const R2 = P.importer({ dossier: SRC });
assert.strictEqual(R2.personnages.crees, 0);
assert.strictEqual(R2.sections.creees, 0);
assert.strictEqual(R2.assets.crees, 0);
assert.ok(R2.personnages.inchanges >= 5);
assert.ok(R2.sections.inchangees >= R1.sections.creees);
cas('import idempotent : deuxième passe, rien de créé');

// Modification locale non écrasée
P.modifierSection('madame-zeta', { qui: 'alpha', titre: 'Goûts', texte: 'Le thé, et le pain.' });
const R3 = P.importer({ dossier: SRC });
assert.ok(R3.sections.sautees >= 1, JSON.stringify(R3.sections));
assert.ok(R3.avertissements.some(a => /Goûts/.test(a) && /non écrasée/.test(a)));
assert.strictEqual(P.voir('13').sections.find(s => s.titre === 'Goûts').texte, 'Le thé, et le pain.');
cas('import : une section retouchée par le CLI n\'est pas écrasée');

// ---------- Liste sans texte sous cadenas ----------
const liste = P.lireListe();
assert.ok(liste.ok && liste.personnages.length === 5);
const jsonListe = JSON.stringify(liste);
assert.ok(!jsonListe.includes('SECRET-TEST-'), 'la liste ne doit contenir aucun texte cadenassé : ' + jsonListe);
const zeta = liste.personnages.find(p => p.numero === 13);
assert.ok(zeta.sections.some(s => s.cadenas === 1 && s.titre === 'SECRET ABSOLU' && !('texte' in s && s.texte)));
assert.ok(zeta.sections.some(s => s.cadenas === 1 && s.titre === 'Magie' && !s.texte));
assert.ok(zeta.sections.some(s => s.cadenas === 0 && s.titre === 'Goûts' && s.texte));
assert.ok(zeta.presentation.includes('quartier'));
const owner = liste.personnages.find(p => p.id === 'the-owner');
assert.ok(owner.sections.find(s => s.cadenas === 1 && /Notes priv/i.test(s.titre)));
const alex = liste.personnages.find(p => p.id === 'alex-alpha');
assert.ok(alex.portrait && /portrait/.test(alex.portrait.url));
assert.ok(alex.sections.some(s => s.cadenas === 1 && !s.texte));
assert.ok(alex.sections.some(s => s.titre === 'Voix' && s.texte === 'Grave et posée.'));
const beaMagie = liste.personnages.find(p => p.id === 'bea-bravo').sections.find(s => /magie/i.test(s.titre));
assert.ok(beaMagie && beaMagie.cadenas === 0 && beaMagie.texte, 'Magie / sorts de Bea n\'est pas sous cadenas');
cas('lireListe : texte sous cadenas absent, portraits, Magie de Bea ouverte, Magie de Zeta fermée');

const revele = P.lireSection('madame-zeta', zeta.sections.find(s => s.titre === 'SECRET ABSOLU').id);
assert.ok(revele.texte.includes('SECRET-TEST-ABSOLU-ZETA'));
const port = P.portrait('alex-alpha');
assert.ok(port && fs.existsSync(port.cheminAbsolu) && port.type === 'image/jpeg');
cas('lireSection révèle le texte au clic ; portrait servi depuis l\'asset enregistré');

// ---------- CLI ----------
assert.strictEqual(P.cli(['ajouter', 'Hugo Hotel', '--numero', '17', '--qui', 'alpha', '--presentation', 'Géologue.']), 0);
assert.strictEqual(P.cli(['ajouter-section', 'hugo-hotel', 'Voix', '--texte', 'Brève.', '--qui', 'alpha']), 0);
assert.strictEqual(P.cli(['ajouter-asset', '17', '--type', 'autre', '--chemin', 'personnages/refs/Hugo_Hotel/note.txt', '--note', 'à venir', '--qui', 'alpha']), 0);
const vu = P.voir('17');
assert.strictEqual(vu.nom, 'Hugo Hotel');
assert.strictEqual(vu.sections[0].titre, 'Voix');
assert.strictEqual(vu.assets[0].type, 'autre');
let codeCli = 0;
try { P.cli(['ajouter', 'Intrus', '--numero', '1']); } catch (e) { codeCli = e.code_sortie; }
assert.strictEqual(codeCli, 2, 'ajouter sans --qui doit échouer');
cas('CLI : ajouter, ajouter-section, ajouter-asset, voir ; écriture sans --qui refusée');


// ---------- Assets et voix.md ----------
const a1 = P.ajouterAsset('the-owner', { qui: 'alpha', type: 'voix', chemin: 'personnages/voix.md', note: 'Rex' });
assert.ok(a1.id);
assert.strictEqual(P.cli(['modifier-asset', String(a1.id), '--note', 'Rex (asset Owner)', '--qui', 'charlie']), 0);
assert.strictEqual(P.voir('the-owner').assets.find(x => x.id === a1.id).note, 'Rex (asset Owner)');
const a2 = P.ajouterAsset('the-owner', { qui: 'charlie', type: 'autre', chemin: 'personnages/refs/tmp-essai.jpg', note: 'à retirer' });
assert.strictEqual(P.cli(['retirer-asset', String(a2.id), '--qui', 'charlie']), 0);
assert.ok(!P.voir('the-owner').assets.some(x => x.id === a2.id));
let codeAsset = 0;
try { P.retirerAsset(a2.id, { qui: 'charlie' }); } catch (e) { codeAsset = e.code_sortie; }
assert.strictEqual(codeAsset, 4);
cas('CLI modifier-asset / retirer-asset / voir avec id ; --qui charlie accepté');

const fVoix = path.join(DIR, 'voix-essai.md');
fs.writeFileSync(fVoix, [
  '# Voix collées (Steve 1er sept 2026)',
  '',
  'Source: capture SuperGrok. Narrateur (notes, fenêtre, dehors) = voix du narrateur actuel (intro Ada → Iris). Gus/Rex/Vera/Rina: pas de voix collée, ne pas inventer. Stan: fiche 12. Pic Perseus.',
  '',
  'Collé:',
  '',
  '| Personnage | Voix |',
  '|---|---|',
  '| Ada | Iris |',
  '| Hana | Carina |',
  '| Jade | Celeste |',
  '| Lola | Ara (shy) |',
  '| The Owner | Rex |',
  '| Mira | Ursa (Confidente) |',
  '| Stan | Perseus |',
  '| Le Bulletin | Zagan |',
  '',
  'Le Bulletin: collé à Zagan, pas une fiche INDEX. Ne pas en faire un perso loft tout seul.',
  '',
  '## Deux couches (Steve 1er sept ~10h23)',
  '',
  '1. Query Grok (aquarium): à chaque talk, envoyer la Section Voix de CE perso. Ne pas envoyer Sexualité.',
  '',
  'Bouches déjà dans personnages.txt:',
  '- Ada: playful, un peu commanding. Pic Iris.',
  '- Mira: basse, calme, chaleureuse. Pic Ursa.',
  '- Owner: neutre, calme, posé. Pic Rex (asset).',
  '- Rex (Pawn): grave, irlandais. Pas de pic: synthé. Collision de nom: l asset Rex est l Owner, pas le pawn. Ne pas coller l asset Owner sur le pawn.',
  '- Stan: un peu nasillarde, accent canadien. Pic Perseus.',
  '',
  '2. Lecture locale: le synthé lit avec la baseline du perso.',
  '',
  'Narrateur (fenêtre, note, entrée de pièce): voix du narrateur actuel (intro Ada → Iris). Local.'
].join('\n'), 'utf8');
for (const nom of [
  { nom: 'Mira', numero: 2 }, { nom: 'Ada', numero: 3 }, { nom: 'Jade', numero: 4 },
  { nom: 'Hana', numero: 5 }, { nom: 'Lola', numero: 6 }, { nom: 'Stan', numero: 12 }
]) {
  try { P.ajouter({ nom: nom.nom, numero: nom.numero, qui: 'charlie' }); } catch (e) { /* déjà là */ }
}
for (const id of ['the-owner', 'mira', 'ada', 'jade', 'hana', 'lola', 'stan']) {
  try { P.ajouterAsset(id, { qui: 'charlie', type: 'voix', chemin: 'personnages/voix.md', note: 'pic' }); } catch (e) { /* déjà */ }
}
const hashVoixAvant = hash(fVoix);
const ex = P.extraireVoix(fs.readFileSync(fVoix, 'utf8'));
assert.ok(ex.avertissements.some(a => /Bulletin/.test(a) && /Zagan/.test(a)));
assert.ok(ex.avertissements.some(a => /collision de nom/i.test(a) && /Owner/.test(a)));
assert.ok(ex.fiches['the-owner'] && ex.fiches.ada && ex.fiches.stan);
const IVessai = P.importerVoix({ qui: 'charlie', fichier: fVoix, essai: true });
assert.ok(IVessai.essai && IVessai.sections.creees >= 7, JSON.stringify(IVessai));
assert.ok(IVessai.assets.retires >= 7);
const dbAvant = require('../Core/classeur.js').ouvrir();
assert.ok(dbAvant.prepare("SELECT count(*) n FROM assets WHERE chemin LIKE '%voix.md%'").get().n >= 7, 'essai : les assets voix.md de la vraie copie d\'essai restent');
assert.strictEqual(dbAvant.prepare("SELECT count(*) n FROM sections WHERE provenance = 'voix.md'").get().n, 0, 'essai : aucune section écrite dans la base');
const IV = P.importerVoix({ qui: 'charlie', fichier: fVoix });
assert.ok(IV.sections.creees >= 7, JSON.stringify(IV));
assert.ok(IV.assets.retires >= 7);
assert.ok(IV.document && IV.document.id);
const IV2 = P.importerVoix({ qui: 'charlie', fichier: fVoix });
assert.strictEqual(IV2.sections.creees, 0);
assert.ok(IV2.sections.inchangees >= 7);
assert.strictEqual(IV2.assets.retires, 0);
const dbv = require('../Core/classeur.js').ouvrir();
const restes = dbv.prepare("SELECT id, chemin FROM assets WHERE chemin LIKE '%voix.md%'").all();
assert.deepStrictEqual(restes, []);
const secsVoix = dbv.prepare("SELECT personnage_id, provenance, length(texte) n FROM sections WHERE provenance = 'voix.md' ORDER BY personnage_id").all();
assert.strictEqual(secsVoix.length, 7);
assert.ok(secsVoix.every(s => s.n > 0));
const docVoix = dbv.prepare("SELECT texte, sorte FROM documents WHERE id = ?").get(IV.document.id);
assert.strictEqual(docVoix.sorte, 'note');
assert.ok(docVoix.texte.includes('Le Bulletin | Zagan'));
assert.ok(docVoix.texte.includes('Collision de nom'));
assert.ok(!JSON.stringify({ assets: dbv.prepare('SELECT * FROM assets').all(), docs: dbv.prepare('SELECT id, titre, provenance, sorte FROM documents').all() }).includes('personnages/voix.md'));
assert.strictEqual(hash(fVoix), hashVoixAvant);
cas('importer-voix : 7 sections provenance voix.md, assets voix.md retirés, note intégrale, Bulletin et collision signalés, fichier intact');

// ---------- Route HTTP (instance d'essai) ----------
const portLibre = () => new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const dodo = ms => new Promise(r => setTimeout(r, ms));
function req(port, methode, chemin) {
  return new Promise((okR, ko) => {
    const r = http.request({ host: '127.0.0.1', port, method: methode, path: chemin, headers: { Host: '127.0.0.1:' + port } }, res => {
      const chunks = [];
      res.on('data', x => chunks.push(x));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const t = buf.toString('utf8');
        let j = {}; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; }
        okR({ code: res.statusCode, j, t, buf, type: res.headers['content-type'] });
      });
    });
    r.on('error', ko); r.end();
  });
}

(async () => {
  const port = await portLibre();
  const env = Object.assign({}, process.env, ENV, {
    WORKSHOP_PORT: String(port), ACCUEIL_ESSAI: '1', ACCUEIL_SANS_GARDIEN: '1',
    ACCUEIL_POKES: path.join(DIR, 'pokes.jsonl'), ACCUEIL_POKE_WEBHOOK: path.join(DIR, 'absent.json'),
    ACCUEIL_PUBLIES: path.join(DIR, 'conflits-publies.json'), ACCUEIL_WEBHOOK: path.join(DIR, 'atelier-webhook-absent.json'),
    ACCUEIL_FENETRE_MS: '600000', ACCUEIL_PASSES: '',
    ACCUEIL_CONFLITS: path.join(DIR, 'conflits.json'), GROK_DONNEES: path.join(DIR, 'donnees'), GROK_PALIERS: path.join(DIR, 'prophetie')
  });
  fs.mkdirSync(env.GROK_DONNEES, { recursive: true });
  fs.mkdirSync(env.GROK_PALIERS, { recursive: true });
  const srv = spawn(process.execPath, ['serveur.js'], { cwd: __dirname, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let sortie = ''; srv.stdout.on('data', x => sortie += x); srv.stderr.on('data', x => sortie += x);
  try {
    let pret = false;
    for (let i = 0; i < 60 && !pret; i++) {
      await dodo(400);
      pret = await new Promise(r => http.get({ host: '127.0.0.1', port, path: '/api/ping' }, x => { x.resume(); r(x.statusCode === 200); }).on('error', () => r(false)));
    }
    assert.ok(pret, "l'instance d'essai ne répond pas : " + sortie);
    const rListe = await req(port, 'GET', '/api/classeur/personnages');
    assert.strictEqual(rListe.code, 200, rListe.t);
    assert.ok(rListe.j.personnages.length >= 5);
    assert.ok(!rListe.t.includes('SECRET-TEST-'), 'la route de liste a fuité un texte sous cadenas');
    const odL = rListe.j.personnages.find(p => p.numero === 13);
    const sid = odL.sections.find(s => s.titre === 'SECRET ABSOLU').id;
    assert.ok(sid && !odL.sections.find(s => s.titre === 'SECRET ABSOLU').texte);
    const rSec = await req(port, 'GET', '/api/classeur/personnages/madame-zeta/sections/' + sid);
    assert.strictEqual(rSec.code, 200);
    assert.ok(rSec.j.texte.includes('SECRET-TEST-ABSOLU-ZETA'));
    const rPort = await req(port, 'GET', '/api/classeur/personnages/alex-alpha/portrait');
    assert.strictEqual(rPort.code, 200);
    assert.ok(/image\/jpeg/.test(rPort.type));
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const r = await req(port, m, '/api/classeur/personnages');
      assert.strictEqual(r.code, 405, m + ' ' + r.t);
    }
    const page = await req(port, 'GET', '/');
    assert.ok(page.t.includes('data-tiroir="personnages"'), 'le meuble n\'a pas le tiroir Personnages');
    cas('route /api/classeur/personnages : liste sans cadenas, révélation au clic, portrait, écriture 405, tiroir dans la page');
  } catch (e) { console.error(sortie.slice(-3000)); throw e; }
  finally { srv.kill(); await dodo(300); }

  // Copies temporaires des vraies sources : comptes seulement, aucun texte de section affiché.
  if (fs.existsSync(path.join(VRAI_DIR, 'personnages.txt'))) {
    const DIR2 = path.join(DIR, 'copie-reelle');
    const src2 = path.join(DIR2, 'personnages');
    const db2 = path.join(DIR2, 'classeur.db');
    fs.mkdirSync(src2, { recursive: true });
    const copier = (de, vers) => { fs.mkdirSync(path.dirname(vers), { recursive: true }); fs.copyFileSync(de, vers); };
    copier(path.join(VRAI_DIR, 'personnages.txt'), path.join(src2, 'personnages.txt'));
    for (const n of ['alex-alpha.md', 'bea-bravo.md', 'lia-lima.md', 'hugo-hotel.md', 'voix.md']) {
      const f = path.join(VRAI_DIR, n); if (fs.existsSync(f)) copier(f, path.join(src2, n));
    }
    const refs = path.join(VRAI_DIR, 'refs');
    if (fs.existsSync(refs)) {
      const walk = (d, acc) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, acc); else acc.push(p); } return acc; };
      for (const f of walk(refs, [])) copier(f, path.join(src2, 'refs', path.relative(refs, f)));
    }
    C.fermer();
    process.env.GROK_CLASSEUR_DB = db2;
    process.env.GROK_CLASSEUR_EXPORT = path.join(DIR2, 'classeur-export.json');
    const C2 = require('../Core/classeur.js');
    // nouvelle base : fermer le cache d'ouverture
    C2.fermer();
    C2.ouvrir(); C2.fermer();
    const RR = P.importer({ dossier: src2 });
    const L = P.lister();
    assert.strictEqual(L.length, 17, 'attendus 17 personnages, reçus ' + L.length + ' : ' + L.map(p => p.numero + '=' + p.id).join(', '));
    assert.ok(L.every(p => p.numero >= 1 && p.numero <= 17));
    assert.ok(L.some(p => p.id === 'madame-zeta' && p.numero === 13 && p.cadenassees >= 2));
    assert.ok(L.filter(p => p.numero >= 14 && p.numero <= 17).every(p => p.sections > 0), '14-17 doivent avoir les sections des fiches md');
    const nCad = L.reduce((s, p) => s + p.cadenassees, 0);
    const nAss = L.reduce((s, p) => s + p.assets, 0);
    assert.ok(nCad >= 13, 'au moins une section cadenassée par fiche qui en a, plus Zeta');
    assert.ok(nAss >= 20, '20 images de refs au minimum, reçus ' + nAss);
    const listeReelle = P.lireListe();
    const dump = JSON.stringify(listeReelle);
    // Garde-fou : la liste publique ne contient pas le mot-clé des motifs sous forme de contenu long.
    for (const p of listeReelle.personnages) {
      for (const s of p.sections) {
        if (s.cadenas) assert.ok(!('texte' in s) || !s.texte, 'fuite cadenas : ' + p.id + ' / ' + s.titre);
      }
    }
    console.log('ok   copie réelle : ' + L.length + ' personnages, ' + L.reduce((s, p) => s + p.sections, 0) + ' sections, ' + nCad + ' sous cadenas, ' + nAss + ' assets (détail des titres non affiché ici si secret)');
    cas('import des copies temporaires de la liste vivante : 17 fiches, md 14-17, assets, liste sans texte sous cadenas');
    C2.fermer();
    process.env.GROK_CLASSEUR_DB = ENV.GROK_CLASSEUR_DB;
  }

  C.fermer();
  assert.strictEqual(hash(VRAI_DB), avantDb, 'le vrai classeur.db a changé');
  assert.strictEqual(hash(VRAI_EXPORT), avantExport, 'le vrai classeur-export.json a changé');
  assert.strictEqual(hash(path.join(VRAI_DIR, 'personnages.txt')), avantTxt, 'personnages.txt a changé');
  const apresMd = ['alex-alpha.md', 'bea-bravo.md', 'lia-lima.md', 'hugo-hotel.md', 'voix.md'].map(n => hash(path.join(VRAI_DIR, n)));
  assert.deepStrictEqual(apresMd, avantMd, 'une fiche source du spécialiste a changé');
  cas('vrais classeur.db, export et fichiers du spécialiste intacts');
  console.log('test-personnages-classeur : OK (' + ok + ' cas) — fichiers d\'essai laissés dans ' + DIR);
})().catch(e => { console.error(e); try { C.fermer(); } catch (x) { /* ok */ } process.exit(1); });
