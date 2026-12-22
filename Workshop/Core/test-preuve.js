#!/usr/bin/env node
// Essai de la preuve d'une tâche (taches.js : etape, verification, sans_code) : stockage, lecture, et qui a le droit d'écrire
// (le propriétaire et le chargé du projet seulement). Base TEMPORAIRE (GROK_TACHES_DB et GROK_DONNEES dans %TEMP%) : la vraie
// base n'est jamais ouverte.
//   node Workshop/Core/test-preuve.js
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawnSync } = require('child_process');
const { DatabaseSync } = require('node:sqlite');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'preuve-'));
const WH = path.join(DIR, 'webhooks'), SANS_GIT = path.join(DIR, 'sans-git');
for (const d of [WH, SANS_GIT]) fs.mkdirSync(d);
for (const k of ['GROK_TACHES_EXPORT', 'GROK_REVEILS', 'GROK_REVEILS_JOURNAL', 'GROK_RACINE']) delete process.env[k];
const DB = path.join(DIR, 'taches.db');
Object.assign(process.env, { GROK_TACHES_DB: DB, GROK_DONNEES: DIR, GROK_WEBHOOKS: WH, GROK_TACHES_SANS_MD: '1', GROK_TACHES_SANS_EXPORT: '1', GROK_TACHES_GIT: '1',
  GROK_DEPOTS: JSON.stringify({ utl: SANS_GIT, 'grok-engine': SANS_GIT }) });

const T = require('./taches.js');
const G = require('./genie.js');
assert.strictEqual(path.resolve(T.fichierBase()), path.resolve(DB), 'base d\'essai seulement');
const taches = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), ...a], { encoding: 'utf8', env: Object.assign({}, process.env) }); return { code: r.status, out: r.stdout || '', err: r.stderr || '' }; };

// Base neuve : chef = chargé de utl, voisin = chargé de grok-engine, expert = spécialiste, main = ouvrier.
function neuve() {
  T.fermer();
  for (const s of ['', '-wal', '-shm']) fs.rmSync(DB + s, { force: true });
  G.ecrireBot('chef', { role: 'charge:utl' });
  G.ecrireBot('voisin', { role: 'charge:grok-engine' });
  G.ecrireBot('expert', { role: 'specialiste:tests' });
  G.ecrireBot('main', {});
}
let n = 0;
const tache = (de, preuve, projet) => T.ajouter({ projet: projet || 'utl', titre: 'Tâche ' + (++n), demandeur: de, source: 'chat', preuve: T.lirePreuve(preuve || {}) });
const total = () => T.liste({}).length;
const refuse = (f, motif) => assert.throws(f, e => e.code_sortie === 4 && motif.test(e.message), 'refus attendu : ' + motif);
const VIDE = { etape: null, verification: null, sans_code: false };

let ok = 0;
const cas = (nom, f) => { f(); ok++; console.log('  ok  ' + nom); };

try {
  cas('une tâche créée sans preuve : rien n\'est demandé, par n\'importe qui', () => {
    neuve();
    assert.deepStrictEqual(T.preuveDe(tache('main').id), VIDE);
    assert.strictEqual(T.lirePreuve({}), null);
  });

  cas('le propriétaire crée une tâche avec ses trois valeurs ; elles se relisent et sont dans l\'historique', () => {
    neuve();
    const t = tache('steve', { etape: '2', verifier: 'node Workshop/Core/test-preuve.js', 'sans-code': 'non' });
    assert.deepStrictEqual(T.preuveDe(t.id), { etape: 2, verification: 'node Workshop/Core/test-preuve.js', sans_code: false });
    assert.match(T.voir(t.id).historique[0].note, /étape 2 ; vérification : node Workshop\/Core\/test-preuve\.js/);
    const s = tache('steve', { 'sans-code': 'oui' });
    assert.deepStrictEqual(T.preuveDe(s.id), { etape: null, verification: null, sans_code: true });
  });

  cas('le chargé du projet crée et modifie ; une valeur vide efface', () => {
    neuve();
    const t = tache('chef', { etape: '1', verifier: 'node essai.js' });
    let r = T.definirPreuve(t.id, T.lirePreuve({ etape: '3' }), { qui: 'chef' });
    assert.deepStrictEqual(r.preuve, { etape: 3, verification: 'node essai.js', sans_code: false }, 'seule la clé donnée change');
    r = T.definirPreuve(t.id, T.lirePreuve({ verifier: '', etape: '' }), { qui: 'chef' });
    assert.deepStrictEqual(r.preuve, VIDE);
    assert.deepStrictEqual(T.voir(t.id).historique.filter(h => h.action === 'preuve').map(h => h.qui), ['chef', 'chef']);
  });

  cas('un bot d\'un autre rôle se fait refuser la création et la modification ; rien n\'est écrit', () => {
    neuve();
    const avant = total();
    for (const qui of ['main', 'expert', 'voisin', 'echo']) refuse(() => tache(qui, { etape: '1' }), /seuls le propriétaire et le chargé du projet/);
    assert.strictEqual(total(), avant, 'aucune tâche créée par un refus');
    const t = tache('chef', { etape: '1', verifier: 'node essai.js' });
    for (const qui of ['main', 'expert', 'voisin']) refuse(() => T.definirPreuve(t.id, T.lirePreuve({ verifier: 'node autre.js' }), { qui }), /charge:utl/);
    refuse(() => T.definirPreuve(t.id, T.lirePreuve({ 'sans-code': 'oui' }), { qui: 'main' }), /charge:utl/);
    assert.deepStrictEqual(T.preuveDe(t.id), { etape: 1, verification: 'node essai.js', sans_code: false }, 'inchangée');
    // Le chargé d'un projet n'écrit que dans le sien.
    assert.strictEqual(T.preuveDe(tache('voisin', { etape: '1' }, 'grok-engine').id).etape, 1);
    refuse(() => tache('chef', { etape: '1' }, 'grok-engine'), /charge:grok-engine/);
  });

  cas('valeurs refusées : étape hors bornes, commande sur deux lignes ou trop longue, sans-code autre que oui ou non', () => {
    for (const o of [{ etape: '0' }, { etape: '1.5' }, { etape: 'deux' }, { etape: '100' }, { verifier: 'a\nb' }, { verifier: 'x'.repeat(501) }, { 'sans-code': 'peut-être' }])
      assert.throws(() => T.lirePreuve(o), e => e.code_sortie === 2, JSON.stringify(o));
  });

  cas('une tâche fermée ne change plus de preuve', () => {
    neuve();
    const t = tache('steve', { etape: '1' });
    T.changer(t.id, 'jeter', 'steve', 'essai');
    refuse(() => T.definirPreuve(t.id, T.lirePreuve({ etape: '2' }), { qui: 'steve' }), /ne change plus/);
  });

  cas('en ligne de commande : ajouter --etape --verifier --sans-code, preuve <id>, refus en code 4', () => {
    neuve();
    T.fermer();
    let r = taches('ajouter', 'Par la commande', '--projet', 'utl', '--de', 'chef', '--etape', '1', '--verifier', 'node essai.js --json', '--json');
    assert.strictEqual(r.code, 0, r.err);
    const id = JSON.parse(r.out).id;
    r = taches('preuve', id); assert.strictEqual(r.code, 0, r.err);
    assert.match(r.out, /étape 1 ; vérification : node essai\.js --json/);
    r = taches('preuve', id, '--sans-code', 'oui', '--qui', 'chef', '--json'); assert.strictEqual(r.code, 0, r.err);
    assert.deepStrictEqual(JSON.parse(r.out).preuve, { etape: 1, verification: 'node essai.js --json', sans_code: true });
    assert.strictEqual(taches('preuve', id, '--verifier', 'node autre.js', '--qui', 'main').code, 4);
    assert.strictEqual(taches('ajouter', 'Refusée', '--projet', 'utl', '--de', 'main', '--etape', '1').code, 4);
    assert.strictEqual(taches('preuve', id, '--etape', 'zéro', '--qui', 'chef').code, 2);
    assert.strictEqual(taches('preuve', id, '--etape', '2').code, 2, '--qui requis pour écrire');
  });

  cas('une base d\'avant reçoit les trois colonnes à l\'ouverture, sans perdre de tâche', () => {
    neuve();
    const t = tache('main');
    T.fermer();
    const brute = new DatabaseSync(DB);
    for (const c of ['etape', 'verification', 'sans_code']) brute.exec('ALTER TABLE taches DROP COLUMN ' + c);
    brute.close();
    assert.deepStrictEqual(T.preuveDe(t.id), VIDE);
    assert.strictEqual(T.voir(t.id).tache.titre, t.titre);
  });

  console.log('test-preuve : ' + ok + ' cas OK');
} finally {
  try { T.fermer(); } catch (e) { /* déjà fermée */ }
  fs.rmSync(DIR, { recursive: true, force: true });
}
