// Tests de la base de tâches (taches.js). Base temporaire dans %TEMP% (GROK_TACHES_DB) : jamais Outils/Workshop/donnees/taches.db.
//   node Workshop/Core/test-taches.js
'use strict';
process.env.GROK_REGLAGE_ACTEURS = JSON.stringify({ importeur: 'delta', reparateur: 'charlie' });
process.env.GROK_REGLAGE_BOTS_TEXTE = JSON.stringify(['delta']); // réglages d'essai : jamais ceux de l'installation
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');

const CLI = path.join(__dirname, 'taches.js');

// Enfant : ajoute N tâches et en fait avancer chacune (écritures simultanées de deux processus).
const dest = t => t && t.role ? t.role.replace(/^specialiste:/, '') : null;
if (process.env.TACHES_TEST_ENFANT) {
  const T = require('./taches.js');
  const qui = process.env.TACHES_TEST_ENFANT;
  for (let i = 0; i < 25; i++) {
    const t = T.ajouter({ projet: 'utl', titre: qui + ' ' + i, demandeur: 'assistant', destinataire: qui, source: 'chat' });
    T.changer(t.id, 'prendre', qui);
    T.changer(t.id, 'finir', qui, 'fait ' + i);
  }
  T.fermer();
  process.exit(0);
}

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'taches-test-'));
const DB = path.join(DIR, 'taches.db');
const EXPORT = path.join(DIR, 'taches-export.json');
process.env.GROK_TACHES_DB = DB;
delete process.env.GROK_TACHES_EXPORT;
delete process.env.GROK_TACHES_SANS_EXPORT;
const T = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : chaque bot nommé ici tient un rôle unique specialiste:<nom>, et
// « destinataire: 'bravo' » (ancien appelant) est traduit en ce rôle à l'ajout. dest(t) : le bot de ce rôle (lecture du test).
for (const b of ['bravo', 'india', 'alpha', 'delta', 'kilo', 'vision', 'mark', 'charlie']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
require('./genie.js').ecrireBot('chef', { role: 'charge:utl' }); require('./genie.js').ecrireBot('chef-ge', { role: 'charge:grok-engine' }); // les chargés d'UTL et du Grok Engine
T.fermer();

let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }
function cli(...args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { env: process.env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
const GENIE = path.join(__dirname, 'genie.js');
function genieCli(...args) {
  const r = spawnSync(process.execPath, [GENIE, ...args], { env: process.env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() };
}
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };

function enfant(qui) {
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, [__filename], { env: Object.assign({}, process.env, { TACHES_TEST_ENFANT: qui }) });
    let err = ''; p.stderr.on('data', d => { err += d; });
    p.on('exit', c => (c === 0 ? res() : rej(new Error(qui + ' code ' + c + '\n' + err))));
  });
}

(async () => {
  assert.strictEqual(T.fichierBase(), path.resolve(DB));
  assert.strictEqual(T.fichierExport(), path.resolve(EXPORT));

  cas('création : schéma v4, WAL, id T-000001, historique « ajouter »', () => {
    const t = T.ajouter({ projet: 'UTL', titre: '  Greta v5  ', demandeur: 'Steve', destinataire: 'Bravo', source: 'chat', details: 'retouche des yeux', priorite: 'haute' });
    assert.strictEqual(t.id, 'T-000001');
    assert.deepStrictEqual([t.projet, t.titre, t.demandeur, dest(t), t.etat, t.priorite, t.source, t.fin], ['utl', 'Greta v5', 'steve', 'bravo', 'envoyee', 1, 'chat', null]);
    const db = T.ouvrir();
    assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
    assert.strictEqual(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'taches_%'").all().map(r => r.name).sort();
    assert.deepStrictEqual(idx, ['taches_adresse', 'taches_doc', 'taches_morceau', 'taches_parent', 'taches_projet_etat']);
    const h = T.voir(t.id).historique;
    assert.strictEqual(h.length, 1);
    assert.deepStrictEqual([h[0].qui, h[0].action, h[0].de_etat, h[0].a_etat], ['steve', 'ajouter', null, 'envoyee']);
  });

  cas('ajout refusé : projet, titre, demandeur, source, priorité, parent, id imposé', () => {
    code(() => T.ajouter({ titre: 'x', demandeur: 'steve', source: 'chat' }), 2);
    code(() => T.ajouter({ projet: 'Jeu Pas Bon!', titre: 'x', demandeur: 'steve', source: 'chat' }), 2);
    code(() => T.ajouter({ projet: 'utl', titre: '  ', demandeur: 'steve', source: 'chat' }), 2);
    code(() => T.ajouter({ projet: 'utl', titre: 'x', source: 'chat' }), 2);
    code(() => T.ajouter({ projet: 'utl', titre: 'x', demandeur: 'steve', source: 'courriel' }), 2);
    code(() => T.ajouter({ projet: 'utl', titre: 'x', demandeur: 'steve', source: 'chat', priorite: 'urgente' }), 2);
    code(() => T.ajouter({ projet: 'utl', titre: 'x', demandeur: 'steve', source: 'chat', parent: 'T-999999' }), 4);
    code(() => T.ajouter({ projet: 'utl', titre: 'x', demandeur: 'steve', source: 'chat', id: 'W-12' }), 2);
    assert.strictEqual(T.liste({ etat: 'tout' }).length, 1); // rien d'écrit
  });

  cas('cycle complet : recue, prendre, bloquer, prendre, finir, valider (fin gardée)', () => {
    const id = 'T-000001';
    assert.strictEqual(T.changer(id, 'recue', 'bravo').etat, 'recue');
    assert.strictEqual(T.changer(id, 'prendre', 'bravo').etat, 'en-cours');
    const b = T.changer(id, 'bloquer', 'bravo', 'attend la texture');
    assert.deepStrictEqual([b.etat, b.note], ['bloquee', 'attend la texture']);
    assert.strictEqual(T.changer(id, 'prendre', 'bravo').etat, 'en-cours');
    const f = T.changer(id, 'finir', 'bravo', 'v5 livrée');
    assert.strictEqual(f.etat, 'finie'); assert.ok(f.fin);
    const v = T.changer(id, 'valider', 'steve');
    assert.strictEqual(v.etat, 'validee'); assert.strictEqual(v.fin, f.fin); assert.strictEqual(v.note, 'v5 livrée');
  });

  cas('transitions refusées : bot qui valide ou jette, saut d\'état, état final, note manquante, inconnue', () => {
    const t = T.ajouter({ projet: 'grok-engine', titre: 'Panneau Fini', demandeur: 'steve', destinataire: 'india', source: 'atelier' });
    let e = code(() => T.changer(t.id, 'valider', 'india'), 4); assert.match(e.message, /seuls le propriétaire et le chargé du projet/);
    code(() => T.changer(t.id, 'jeter', 'alpha'), 4);
    e = code(() => T.changer(t.id, 'valider', 'steve'), 4); assert.match(e.message, /depuis « envoyee » \(permis depuis : finie\)/);
    code(() => T.changer(t.id, 'bloquer', 'india'), 2);       // note obligatoire
    code(() => T.changer(t.id, 'rouvrir', 'steve', 'non'), 4);    // pas finie
    code(() => T.changer(t.id, 'envoler', 'steve'), 2);
    code(() => T.changer(t.id, 'prendre', ''), 2);
    code(() => T.changer('T-424242', 'prendre', 'alpha'), 4);
    T.changer(t.id, 'prendre', 'india');
    code(() => T.changer(t.id, 'recue', 'india'), 4);         // retour en arrière
    code(() => T.changer('T-000001', 'prendre', 'bravo'), 4);   // validee est final
    code(() => T.changer('T-000001', 'jeter', 'steve'), 4);
    assert.strictEqual(T.voir(t.id).tache.etat, 'en-cours');
    T.changer(t.id, 'liberer', 'india'); // une passe vivante à la fois par bot (27 nov. 2026) : charlie rend celle-ci avant d'en prendre une autre
  });

  cas('le Workshop agit au nom de Steve ; jeter puis rouvrir avec une raison', () => {
    const t = T.ajouter({ projet: 'grok-engine', titre: 'Bouton mort', demandeur: 'steve', source: 'atelier' });
    const j = T.changer(t.id, 'jeter', 'atelier', 'plus utile');
    assert.strictEqual(j.etat, 'jetee'); assert.ok(j.fin);
    code(() => T.changer(t.id, 'rouvrir', 'steve'), 2);
    const r = T.changer(t.id, 'rouvrir', 'steve', 'finalement oui');
    assert.strictEqual(r.etat, 'envoyee'); assert.strictEqual(r.fin, null);
  });

  cas('mes : seulement les tâches ouvertes du bot (filtre projet)', () => {
    T.ajouter({ projet: 'utl', titre: 'Musique égout', demandeur: 'assistant', destinataire: 'alpha', source: 'chat', priorite: 'basse' });
    T.ajouter({ projet: 'grok-engine', titre: 'Registre', demandeur: 'assistant', destinataire: 'alpha', source: 'chat', priorite: 'haute' });
    const fini = T.ajouter({ projet: 'utl', titre: 'Déjà fait', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
    T.changer(fini.id, 'finir', 'alpha');
    T.ajouter({ projet: 'utl', titre: 'Pas pour alpha', demandeur: 'steve', destinataire: 'delta', source: 'chat' });
    const m = T.mes('Alpha');
    assert.deepStrictEqual(m.map(t => t.titre), ['Registre', 'Musique égout']); // priorité d'abord
    assert.deepStrictEqual(T.mes('alpha', { projet: 'utl' }).map(t => t.titre), ['Musique égout']);
    assert.deepStrictEqual(T.mes('personne-de-connu'), []);
    code(() => T.mes(''), 2);
    assert.ok(T.liste({}).some(t => t.id === fini.id));                      // finie : visible par défaut (à valider)
    assert.ok(!T.liste({}).some(t => t.id === 'T-000001'));                  // validee : cachée par défaut
    assert.ok(T.liste({ etat: 'tout' }).some(t => t.id === 'T-000001'));
    assert.deepStrictEqual(T.liste({ palier: 'ouvrier' }).map(t => t.titre), ['Bouton mort']);
    assert.ok(T.liste({ etat: 'finie,validee', projet: 'utl' }).every(t => t.projet === 'utl' && ['finie', 'validee'].includes(t.etat)));
    code(() => T.liste({ etat: 'fini' }), 2);
  });

  cas('historique : complet, ordonné, en ajout seulement ; aucune tâche ne s\'efface', () => {
    const h = T.voir('T-000001').historique;
    assert.deepStrictEqual(h.map(x => x.action), ['ajouter', 'recue', 'prendre', 'bloquer', 'prendre', 'finir', 'valider']);
    assert.deepStrictEqual(h.map(x => x.a_etat), ['envoyee', 'recue', 'en-cours', 'bloquee', 'en-cours', 'finie', 'validee']);
    assert.strictEqual(h[3].note, 'attend la texture');
    const db = T.ouvrir();
    assert.throws(() => db.exec("UPDATE historique SET note = 'x'"), /ajout seulement/);
    assert.throws(() => db.exec('DELETE FROM historique'), /ajout seulement/);
    assert.throws(() => db.exec("DELETE FROM taches WHERE id = 'T-000001'"), /ne s'efface pas/);
    code(() => T.voir('T-000999'), 4);
  });

  cas('parent : une sous-tâche pointe vers une tâche existante', () => {
    const s = T.ajouter({ projet: 'grok-engine', titre: 'Sous-tâche', demandeur: 'assistant', destinataire: 'alpha', source: 'babillard', parent: 'T-000002' });
    assert.strictEqual(s.parent, 'T-000002');
  });

  cas('import : id et date d\'origine gardés (préparation de l\'étape 3)', () => {
    const i = T.ajouter({ projet: 'utl', titre: 'Vieux souhait', demandeur: 'steve', source: 'import', id: 'W-123', quand: '2026-11-19T10:00:00.000Z' });
    assert.deepStrictEqual([i.id, i.cree], ['W-123', '2026-11-19T10:00:00.000Z']);
    assert.throws(() => T.ajouter({ projet: 'utl', titre: 'Doublon', demandeur: 'steve', source: 'import', id: 'W-123' }), /UNIQUE/);
  });

  cas('export : automatique, trié, stable, avec historique ; inchangé si rien ne bouge', () => {
    const o = JSON.parse(fs.readFileSync(EXPORT, 'utf8'));
    const n = T.liste({ etat: 'tout' }).length;
    assert.strictEqual(o.format, 1); assert.strictEqual(o.taches.length, n);
    assert.strictEqual(o.taches[0].id, 'T-000001');
    assert.strictEqual(o.taches[0].historique.length, 7);
    assert.ok(!('n' in o.taches[0]));
    const avant = fs.readFileSync(EXPORT, 'utf8');
    const r = T.exporter();
    assert.strictEqual(r.change, false);
    assert.strictEqual(fs.readFileSync(EXPORT, 'utf8'), avant);
    assert.deepStrictEqual(fs.readdirSync(DIR).filter(f => f.endsWith('.tmp')), []);
  });

  cas('CLI : sortie compacte, --json, codes 0 / 2 / 4', () => {
    let r = cli('ajouter', 'Bouton', 'demande', '--projet', 'grok-engine', '--role', 'specialiste:india', '--de', 'steve', '--details', 'écrit dans la base');
    assert.strictEqual(r.code, 0, r.err);
    const id = r.out.split(' ')[0];
    assert.match(r.out, /^T-\d{6} grok-engine envoyee @specialiste:india : Bouton demande$/);
    assert.strictEqual(T.voir(id).tache.source, 'chat'); // source par défaut
    r = cli('prendre', id, '--qui', 'india'); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, / en-cours /);
    r = genieCli('finir', id, '--qui', 'india', 'branché', 'et', 'testé'); assert.strictEqual(r.code, 0, r.err);
    assert.match(r.out.split('\n')[0], / — branché et testé$/);
    assert.match(r.out.split('\n').pop(), /^Tâche finie : arrête-toi/);
    r = cli('valider', id, '--qui', 'india'); assert.strictEqual(r.code, 4); assert.match(r.err, /seuls le propriétaire et le chargé du projet/);
    r = cli('valider', id, '--qui', 'steve'); assert.strictEqual(r.code, 0);
    r = cli('mes', '--qui', 'alpha', '--json'); assert.strictEqual(r.code, 0);
    assert.deepStrictEqual(JSON.parse(r.out).map(t => t.titre), ['Registre', 'Sous-tâche', 'Musique égout']);
    r = cli('mes', '--qui', 'alpha'); assert.strictEqual(r.out.split('\n').filter(l => /^(⚡ URGENT )?(T-|W-)/.test(l)).length, 3);
    r = cli('mes', '--qui', 'nouveau'); assert.strictEqual(r.out, '(aucune)');
    r = cli('voir', id); assert.strictEqual(r.code, 0); assert.strictEqual(r.out.split('\n').length, 2 + 1 + 4);
    r = cli('voir', id, '--json'); assert.strictEqual(JSON.parse(r.out).historique.length, 4);
    r = cli('liste', '--projet', 'utl', '--etat', 'envoyee'); assert.ok(r.out.split('\n').every(l => / utl envoyee /.test(l)));
    r = cli('export'); assert.strictEqual(r.code, 0); assert.match(r.out, /inchangé/);
    assert.strictEqual(cli('voir', 'T-777777').code, 4);
    assert.strictEqual(genieCli('finir', 'T-000001', '--qui', 'alpha').code, 4);
    assert.strictEqual(cli('bidule').code, 2);
    assert.strictEqual(cli().code, 2);
    assert.strictEqual(cli('--aide').code, 0);
    assert.strictEqual(cli('ajouter', 'x', '--projet', 'utl').code, 2);            // --de manquant
    assert.strictEqual(cli('mes', '--qui').code, 2);                               // valeur manquante
    assert.strictEqual(cli('liste', '--couleur', 'bleu').code, 2);                 // option inconnue
  });

  cas('règles de Steve (14 h 48) : ses tâches seulement, le chargé assigne, finie reste à Steve, assigner', () => {
    const t = T.ajouter({ projet: 'utl', titre: 'Pour bravo', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
    let e = code(() => T.changer(t.id, 'prendre', 'alpha'), 4); assert.match(e.message, /est à bravo : un bot n'avance que ses propres tâches/);
    code(() => T.changer(t.id, 'recue', 'delta'), 4);
    code(() => T.changer(t.id, 'recue', 'chef'), 4);                         // le chargé n'avance pas la tâche d'un autre
    assert.strictEqual(T.changer(t.id, 'recue', 'steve').etat, 'recue');      // le propriétaire, toutes
    assert.strictEqual(T.changer(t.id, 'prendre', 'bravo').etat, 'en-cours');
    assert.strictEqual(T.changer(t.id, 'finir', 'bravo').etat, 'finie');
    e = code(() => T.changer(t.id, 'prendre', 'bravo'), 4); assert.match(e.message, /depuis « finie »/); // plus de reprise par un bot
    code(() => T.changer(t.id, 'prendre', 'chef'), 4);
    code(() => T.changer(t.id, 'rouvrir', 'chef', 'non'), 4);
    assert.strictEqual(T.changer(t.id, 'rouvrir', 'steve', 'à refaire').etat, 'envoyee');

    const s = T.ajouter({ projet: 'grok-engine', titre: 'Sans destinataire', demandeur: 'steve', source: 'atelier' });
    e = code(() => T.changer(s.id, 'prendre', 'alpha'), 4); assert.match(e.message, /est à ouvrier : un bot n'avance que ses propres tâches/); // palier ouvrier : Genie la donne
    const RA = { role: 'specialiste:alpha' }, RS = { role: 'specialiste:india' };
    e = code(() => T.assigner(s.id, RA, 'alpha'), 4); assert.match(e.message, /seul le chargé du projet grok-engine/);   // pas d'auto-assignation
    code(() => T.assigner(s.id, '', 'chef-ge'), 2);
    code(() => T.assigner(s.id, { role: 'Pas Bon' }, 'chef-ge'), 2);                             // rôle mal formé
    code(() => T.assigner(s.id, RA, 'chef'), 4);                                                // le chargé d'un autre projet
    let a = T.assigner(s.id, RA, 'chef-ge', 'c\'est du code');
    assert.deepStrictEqual([dest(a), a.etat], ['alpha', 'envoyee']);
    T.changer(s.id, 'prendre', 'alpha');
    code(() => T.assigner(s.id, RA, 'chef-ge'), 4);                                              // déjà à lui
    a = T.assigner(s.id, RS, 'atelier');                                                    // redonnée : repart de envoyee
    assert.deepStrictEqual([dest(a), a.etat, a.pris_par], ['india', 'envoyee', null]);
    code(() => T.changer(s.id, 'finir', 'alpha'), 4);                                           // plus à lui
    const h = T.voir(s.id).historique.filter(x => x.action === 'assigner');
    assert.deepStrictEqual(h.map(x => [x.qui, x.de_etat, x.a_etat, x.note]), [
      ['chef-ge', 'envoyee', 'envoyee', "ouvrier -> specialiste:alpha : c'est du code"], ['atelier', 'en-cours', 'envoyee', 'specialiste:alpha -> specialiste:india']]);
    T.changer(s.id, 'finir', 'india');
    code(() => T.assigner(s.id, RA, 'chef-ge'), 4);                                              // finie : plus assignable
    T.changer(s.id, 'valider', 'steve'); T.changer(t.id, 'jeter', 'steve');

    const b = T.ajouter({ projet: 'grok-engine', titre: 'Pont', demandeur: 'charlie', destinataire: 'charlie', source: 'babillard', id: 'Tmwtest01' });
    assert.strictEqual(b.id, 'Tmwtest01'); T.changer(b.id, 'finir', 'charlie'); T.changer(b.id, 'valider', 'steve');
    let r = cli('assigner', 'T-000002', '--role', 'specialiste:delta', '--qui', 'alpha'); assert.strictEqual(r.code, 4);
    r = cli('assigner', 'T-000002'); assert.strictEqual(r.code, 2);
  });

  cas('corriger : propriétaire, chargé du projet, correcteur de la config ; refus d\'un autre bot ; historique conservé ; aucun réveil ; projet', () => {
    const t = T.ajouter({ projet: 'utl', titre: 'Ancien titre', details: 'contexte', demandeur: 'steve', destinataire: 'bravo', source: 'chat' });
    const etat0 = t.etat, dest0 = dest(t), prio0 = t.priorite, n0 = T.voir(t.id).historique.length;

    const c1 = T.corriger(t.id, 'bravo', 'Titre du propriétaire', 'faute de frappe');
    assert.strictEqual(c1.titre, 'Titre du propriétaire');
    assert.strictEqual(c1.details, '');
    assert.match(T.voir(t.id).historique.slice(-1)[0].note, /details : « contexte » -> «  »/);
    assert.deepStrictEqual([c1.etat, dest(c1), c1.priorite], [etat0, dest0, prio0]);
    const h1 = T.voir(t.id).historique;
    assert.strictEqual(h1.length, n0 + 1);
    const d1 = h1[h1.length - 1];
    assert.deepStrictEqual([d1.qui, d1.action, d1.de_etat, d1.a_etat], ['bravo', 'corriger', etat0, etat0]);
    assert.match(d1.note, /Ancien titre/);
    assert.match(d1.note, /Titre du propriétaire/);
    assert.match(d1.note, /faute de frappe/);
    assert.ok(d1.quand);

    const e = code(() => T.corriger(t.id, 'alpha', 'Piraté'), 4);
    assert.match(e.message, /seul le chargé du projet ou le bot qui la tient/);
    // Correcteur en plus, propre à l'installation (config « bots_texte ») : une config d'essai l'autorise, sans config il est refusé.
    const corrige = cfg => { const f = path.join(DIR, 'cfg-corr-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify(cfg));
      // Même titre que l'actuel : rien ne change dans la base ; seul compte le motif du refus (droit, ou « rien à corriger »).
      return spawnSync(process.execPath, ['-e', "const T = require('./taches.js'); try { T.corriger(process.argv[1], 'editeur-essai', T.voir(process.argv[1]).tache.titre); console.log('ok'); } catch (e) { console.log(e.message); }", t.id], { cwd: __dirname, env: Object.assign({}, process.env, { WORKSHOP_CONFIG: f, GROK_REGLAGE_BOTS_TEXTE: '' }), encoding: 'utf8' }).stdout.trim(); };
    assert.ok(!/seul le chargé du projet/.test(corrige({ bots_texte: ['editeur-essai'] })), 'le correcteur de la config a le droit'); assert.match(corrige({}), /seul le chargé du projet/);
    assert.strictEqual(T.voir(t.id).tache.titre, 'Titre du propriétaire');
    assert.strictEqual(T.voir(t.id).historique.length, n0 + 1);
    assert.strictEqual(T.voir(t.id).tache.etat, etat0);

    const c2 = T.corriger(t.id, 'chef', 'Titre du chargé');
    assert.strictEqual(c2.titre, 'Titre du chargé');
    assert.deepStrictEqual([c2.etat, dest(c2)], [etat0, dest0]);
    const d2 = T.voir(t.id).historique.slice(-1)[0];
    assert.deepStrictEqual([d2.qui, d2.action, d2.de_etat, d2.a_etat], ['chef', 'corriger', etat0, etat0]);
    assert.match(d2.note, /Titre du propriétaire/);

    const c3 = T.corriger(t.id, 'delta', 'Titre Delta', 'mauvais projet', 'grok-engine');
    assert.deepStrictEqual([c3.titre, c3.projet, c3.etat, dest(c3)], ['Titre Delta', 'grok-engine', etat0, dest0]);
    const d3 = T.voir(t.id).historique.slice(-1)[0];
    assert.strictEqual(d3.qui, 'delta');
    assert.strictEqual(d3.de_etat, etat0); assert.strictEqual(d3.a_etat, etat0);
    assert.match(d3.note, /projet : utl -> grok-engine/);
    assert.match(d3.note, /mauvais projet/);

    const c4 = T.corriger(t.id, 'chef-ge', '', '', 'utl');
    assert.deepStrictEqual([c4.projet, c4.titre, c4.etat], ['utl', 'Titre Delta', etat0]);
    assert.match(T.voir(t.id).historique.slice(-1)[0].note, /projet : grok-engine -> utl/);

    let ev = code(() => T.corriger(t.id, 'chef', '', '', 'UTL_X'), 2);
    assert.match(ev.message, /projet invalide/);
    ev = code(() => T.corriger(t.id, 'chef', '', '', 'Bad Project'), 2);
    assert.match(ev.message, /projet invalide/);
    ev = code(() => T.corriger(t.id, 'chef', '', '', 'utl'), 4);
    assert.match(ev.message, /déjà dans le projet utl/);
    ev = code(() => T.corriger(t.id, 'chef', 'Titre Delta'), 4);
    assert.match(ev.message, /déjà celui-là/);
    code(() => T.corriger(t.id, '', 'x'), 2);
    code(() => T.corriger(t.id, 'chef', ''), 2);

    // T-000651 : corriger le demandeur (le chargé du projet, Steve, le Workshop seulement ; raison requise ; tracé ; rien d'autre ne bouge)
    const dem0 = T.voir(t.id).tache.demandeur, nH = T.voir(t.id).historique.length;
    code(() => T.corrigerDemandeur(t.id, 'alpha', 'steve', 'ordre'), 4);
    code(() => T.corrigerDemandeur(t.id, 'bravo', 'steve', 'ordre'), 4);
    code(() => T.corrigerDemandeur(t.id, 'chef', 'steve', ''), 2);
    code(() => T.corrigerDemandeur(t.id, 'chef', 'Bad Name', 'ordre'), 2);
    assert.strictEqual(T.voir(t.id).tache.demandeur, dem0); assert.strictEqual(T.voir(t.id).historique.length, nH);
    const cd = T.corrigerDemandeur(t.id, 'chef', dem0 === 'steve' ? 'assistant' : 'steve', 'ordre direct de Steve');
    assert.deepStrictEqual([cd.etat, dest(cd), cd.priorite, cd.titre], [etat0, dest0, prio0, 'Titre Delta']);
    const hd = T.voir(t.id).historique.slice(-1)[0];
    assert.deepStrictEqual([hd.qui, hd.action, hd.de_etat, hd.a_etat], ['chef', 'corriger', etat0, etat0]);
    assert.match(hd.note, new RegExp('demandeur : ' + dem0 + ' -> .*ordre direct de Steve'));
    code(() => T.corrigerDemandeur(t.id, 'chef', cd.demandeur, 'encore'), 4);
    T.corrigerDemandeur(t.id, 'steve', dem0, 'remis');

    let r = cli('corriger', t.id, '--qui', 'delta', 'Titre CLI', 'depuis le CLI');
    assert.strictEqual(r.code, 0); assert.match(r.out, /Titre CLI/);
    assert.strictEqual(T.voir(t.id).tache.etat, etat0);
    r = cli('corriger', t.id, '--qui', 'alpha', 'Nope');
    assert.strictEqual(r.code, 4); assert.match(r.err, /seul le chargé du projet ou le bot qui la tient/);
    r = cli('corriger', t.id, '--qui', 'chef', '--projet', 'grok-engine');
    assert.strictEqual(r.code, 0); assert.match(r.out, /grok-engine/);
    assert.strictEqual(T.voir(t.id).tache.titre, 'Titre CLI');
    assert.strictEqual(T.voir(t.id).tache.etat, etat0);
    r = cli('corriger', t.id, '--qui', 'chef-ge', '--projet', '!!!');
    assert.strictEqual(r.code, 2); assert.match(r.err, /projet invalide/);
    r = cli('corriger', t.id, '--qui', 'chef-ge');
    assert.strictEqual(r.code, 2);
    r = cli('corriger');
    assert.strictEqual(r.code, 2);
  });

  cas('corriger : texte de plus de 160 caractères, ligne complète ; import comme W-306 sans empilement', () => {
    const meta = id => T.ouvrir().prepare('SELECT titre, details, ligne FROM taches WHERE id = ?').get(id);
    const nouveau = 'Nouveau texte complet de correction qui dépasse largement cent soixante caractères pour forcer la coupe du titre et montrer si la ligne de wishlist et les détails sont bien réécrits, avec une fin bien visible FIN-UNIQUE.';
    assert.ok(nouveau.length > 160);

    const long354 = "W-354 Test : I et la Veine : I ouvre l'inventaire, jamais Tab ; Tab arme la Veine (8 garanti) ; +1 point / 30 s ; max = (Dex + Int + Vol) / 2 arrondi vers le bas ; tous les points se dépensent. [Kilo] (U1 ; proposé) (dépend de : W-344, W-346, W-267, P1.4d) (absorbe W-267)";
    const a = T.ajouter({ projet: 'utl', titre: 'tmp-354', demandeur: 'steve', destinataire: 'kilo', source: 'chat' });
    T.ouvrir().prepare('UPDATE taches SET titre = ?, details = ?, ligne = ? WHERE id = ?').run(long354, '', long354, a.id);
    const c354 = T.corriger(a.id, 'chef', nouveau, 'ligne coupée');
    const m354 = meta(a.id);
    assert.ok(c354.titre.endsWith('…'));
    assert.ok(c354.titre.length <= T.TITRE_COURT);
    assert.strictEqual(m354.details, nouveau);
    assert.strictEqual(m354.ligne, nouveau);
    assert.ok(m354.ligne.includes('FIN-UNIQUE'));
    assert.ok(!m354.ligne.includes('…'));
    assert.ok(!m354.details.includes(long354));
    assert.strictEqual(c354.etat, 'envoyee');

    const full306 = "W-306 Contenu des sauvegardes : Chaque emplacement (P1.4b6) garde tout l'état : stats, blessures, Veine, flags de Greta et du capybara, options montées, inventaire porté et poids, réputations par vendeur, objets déposés dans le monde. [Alpha] (U1 ; proposé par Vision, non validé (implication) ; VISION · Interface et gabarit AAA ; Vision, trous du sondage, 19 nov. 14 h 37) (dépend de : P1.4b6)";
    const titre306 = full306.slice(0, 300);
    const b = T.ajouter({ projet: 'utl', titre: 'tmp-306', demandeur: 'steve', destinataire: 'alpha', source: 'import', id: 'W-306-test' });
    T.ouvrir().prepare('UPDATE taches SET titre = ?, details = ?, ligne = ? WHERE id = ?').run(titre306, full306, full306, b.id);
    const c306 = T.corriger(b.id, 'delta', nouveau, 'mélange et empilement');
    const m306 = meta(b.id);
    assert.ok(c306.titre.endsWith('…'));
    assert.strictEqual(m306.details, nouveau);
    assert.strictEqual(m306.ligne, nouveau);
    assert.ok(m306.ligne.includes('FIN-UNIQUE'));
    assert.ok(!/P1\.4b6|Greta|sondage|VISION/.test(m306.ligne));
    assert.ok(!/P1\.4b6|Greta|sondage|VISION/.test(m306.details));
    const h = T.voir(b.id).historique.filter(x => x.action === 'corriger').pop();
    assert.match(h.note, /details : « W-306 Contenu des sauvegardes/);
    assert.match(h.note, /FIN-UNIQUE/);
    assert.strictEqual(h.de_etat, h.a_etat);
  });




  await (async () => {
    const avant = T.liste({ etat: 'tout' }).length;
    T.fermer();
    await Promise.all([enfant('alpha'), enfant('delta')]);
    cas('deux processus écrivent en même temps : rien de perdu, ids uniques et suivis, export complet', () => {
      const tout = T.liste({ etat: 'tout' });
      assert.strictEqual(tout.length, avant + 50);
      const ids = tout.map(t => t.id).filter(i => /^T-/.test(i));
      assert.strictEqual(new Set(ids).size, ids.length);
      const rangs = T.ouvrir().prepare("SELECT n, id FROM taches WHERE id LIKE 'T-%'").all();
      assert.ok(rangs.every(r => r.id === 'T-' + String(r.n).padStart(6, '0'))); // l'id suit le rang d'insertion
      for (const q of ['alpha', 'delta']) {
        const l = tout.filter(t => t.titre.startsWith(q + ' '));
        assert.strictEqual(l.length, 25);
        assert.ok(l.every(t => t.etat === 'finie' && dest(t) === q));
        assert.ok(l.every(t => T.voir(t.id).historique.length === 3));
      }
      const o = JSON.parse(fs.readFileSync(EXPORT, 'utf8'));
      assert.strictEqual(o.taches.length, avant + 50);
      assert.deepStrictEqual(fs.readdirSync(DIR).filter(f => f.endsWith('.tmp')), []);
    });
  })();

  cas('ajouter --qui (autre nom de --de), liberer (retour à faire), tri de Steve et tâches des bots (étape 4)', () => {
    let r = cli('ajouter', 'Demande', 'par', 'Assistant', '--projet', 'utl', '--role', 'specialiste:alpha', '--qui', 'assistant');
    assert.strictEqual(r.code, 0, r.err); const id = r.out.split(' ')[0];
    assert.strictEqual(T.voir(id).tache.demandeur, 'assistant');
    r = cli('ajouter', 'X', '--projet', 'utl', '--qui', 'assistant', '--de', 'Assistant'); assert.strictEqual(r.code, 0, r.err); // même nom : accepté
    r = cli('ajouter', 'X', '--projet', 'utl', '--qui', 'assistant', '--de', 'steve'); assert.strictEqual(r.code, 2); assert.match(r.err, /diffèrent/);
    r = cli('ajouter', 'X', '--projet', 'utl'); assert.strictEqual(r.code, 2); assert.match(r.err, /--de \(ou --qui\) requis/);
    assert.match(cli('--aide').out, /--de <qui> \(ou --qui <qui>\)/);
    assert.match(cli('--aide').out, /--de \(ou --qui\) requis.*projet explicite.*parent ou chargé demandeur/);
    r = cli('ajouter', 'X', '--qui', 'assistant'); assert.strictEqual(r.code, 2); assert.match(r.err, /--projet requis/);
    r = cli('prendre', id, '--qui', 'alpha'); assert.strictEqual(r.code, 0);
    r = cli('liberer', id, '--qui', 'bravo'); assert.strictEqual(r.code, 4);
    r = cli('liberer', id, '--qui', 'alpha'); assert.strictEqual(r.code, 0); assert.match(r.out, / envoyee /);
    assert.ok(T.tachesBots().every(t => ['recue', 'en-cours', 'bloquee', 'finie'].includes(t.etat) || t.source === 'babillard'));
    assert.throws(() => T.trier({ id, action: 'garder', qui: 'alpha' }), /réservé à Steve/);
    const g = T.trier({ id, action: 'garder', qui: 'steve', appareil: 'PC' });
    assert.strictEqual(T.gestesTri().decisions.get(id).action, 'garder');
    T.changer(id, 'prendre', 'alpha'); // le geste ne décrit plus la tâche : il ne compte plus
    assert.strictEqual(T.gestesTri().decisions.get(id), undefined);
    assert.throws(() => T.trier({ action: 'annuler', annule: g.n + 1000, qui: 'steve' }), /rien à annuler/);
  });

  cas('migration v1 -> v4 en place : tâches, historique, ids et protections gardés ; « fusionnee » accepté', () => {
    T.fermer();
    const { DatabaseSync } = require('node:sqlite');
    const V1 = path.join(DIR, 'v1.db'), d = new DatabaseSync(V1);
    d.exec('BEGIN'); T._schemaV1(d); d.exec('COMMIT');
    assert.strictEqual(d.prepare('PRAGMA user_version').get().user_version, 1);
    d.prepare("INSERT INTO taches (id, projet, titre, demandeur, destinataire, etat, source, cree, maj) VALUES ('Tmwvieux1','grok-engine','Pont v1','charlie','charlie','en-cours','babillard','2026-11-21T19:00:00.000Z','2026-11-21T19:00:00.000Z')").run();
    d.prepare("INSERT INTO taches (id, projet, titre, demandeur, etat, source, cree, maj) VALUES ('T-000002','utl','Deux','steve','envoyee','chat','x','x')").run();
    d.prepare("INSERT INTO historique (tache, quand, qui, action, a_etat) VALUES ('Tmwvieux1','2026-11-21T19:00:00.000Z','charlie','ajouter','envoyee')").run();
    d.close();
    process.env.GROK_TACHES_DB = V1;
    const db = T.ouvrir();
    assert.strictEqual(db.prepare('PRAGMA user_version').get().user_version, T.VERSION);
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'questions'").get(), 'table questions (v3)');
    assert.strictEqual(T.voir('Tmwvieux1').tache.etat, 'en-cours'); assert.deepStrictEqual(T.voir('Tmwvieux1').historique.map(h => h.action), ['ajouter', 'adresse']); // T-000760 : destinataire -> adresse (+ pris_par)
    assert.deepStrictEqual([T.voir('Tmwvieux1').tache.palier, T.voir('Tmwvieux1').tache.role, T.voir('Tmwvieux1').tache.pris_par], ['ouvrier', null, 'charlie']); // base v1 sans bots inscrits : ouvrier, tenue par charlie (commencée)
    assert.deepStrictEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    assert.strictEqual(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
    assert.throws(() => db.exec("DELETE FROM taches WHERE id = 'Tmwvieux1'"), /ne s'efface pas/);
    assert.throws(() => db.exec("UPDATE historique SET note = 'x'"), /ajout seulement/);
    const n = T.ajouter({ projet: 'utl', titre: 'Après migration', demandeur: 'steve', source: 'chat' });
    assert.strictEqual(n.id, 'T-000003'); // le compteur continue
    T.changer('T-000002', 'prendre', 'steve');
    assert.strictEqual(T.fusionner('T-000002', 'T-000003', 'steve').etat, 'fusionnee');
    assert.throws(() => db.exec("UPDATE taches SET etat = 'perdue' WHERE id = 'T-000003'"), /CHECK/);
    T.fermer(); process.env.GROK_TACHES_DB = DB;
  });

  cas('rien ne se coupe au stockage : titre long -> titre court + texte entier dans details (CLI aussi), notes entières', () => {
    const long = ('Souhait très long de Steve avec beaucoup de mots pour dépasser toutes les anciennes limites ').repeat(6).trim() + ' FIN-DU-TEXTE';
    assert.ok(long.length > 500);
    const t = T.ajouter({ projet: 'utl', titre: long, details: 'Détails déjà là', demandeur: 'steve', source: 'chat' });
    assert.ok(t.titre.length <= T.TITRE_COURT && t.titre.endsWith('…'), t.titre);
    assert.ok(long.startsWith(t.titre.slice(0, -1)) && !/\s…$/.test(t.titre));
    assert.strictEqual(t.details, long + '\n\nDétails déjà là');
    const r = cli('ajouter', long, '--projet', 'utl', '--de', 'steve', '--json'); assert.strictEqual(r.code, 0, r.err);
    const c = JSON.parse(r.out); assert.strictEqual(c.details, long); assert.ok(c.titre.length <= T.TITRE_COURT);
    const court = T.ajouter({ projet: 'utl', titre: 'Court', demandeur: 'steve', source: 'chat' });
    assert.deepStrictEqual([court.titre, court.details], ['Court', '']);
    const note = 'n'.repeat(3000);
    T.noter(t.id, 'steve', note); assert.ok(T.voir(t.id).tache.sous.includes(note));
    assert.strictEqual(T.changer(t.id, 'prendre', 'steve', note).note, note);
    code(() => T.ajouter({ projet: 'utl', titre: 'x'.repeat(200001), demandeur: 'steve', source: 'chat' }), 2); // trop long = erreur, jamais une coupe
  });

  cas('reparer-textes : import coupé à 300 restauré depuis la source (ligne, Absorbe, archive), bot.js à 200 marqué ; WISHLIST identique ; rejouable', () => {
    T.fermer();
    const R = path.join(DIR, 'reparer.db'); process.env.GROK_TACHES_DB = R; process.env.GROK_TACHES_SANS_MD = '1';
    const db = T.ouvrir(), q = 'x', long = n => ('mot' + n + ' ').repeat(120).trim();
    db.prepare("INSERT INTO documents (doc, chemin, projets, gabarit, empreinte, maj) VALUES ('utl','Jeux/essai/WISHLIST.md','[\"utl\"]','# Essai\n','x','x')").run();
    const ins = (id, titre, o) => { o = o || {}; db.prepare('INSERT INTO taches (id, projet, titre, details, demandeur, etat, source, parent, cree, maj, doc, section, rang, marque, prefixe, ligne, sous, pris_par) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, 'utl', titre, o.details || '', 'steve', o.etat || 'envoyee', o.source || 'import', o.parent || null, q, q, o.doc || null, o.doc ? 'Section A' : null, o.rang == null ? null : o.rang, o.doc ? ' ' : null, o.doc ? '- [ ] ' : null, o.ligne == null ? null : o.ligne, o.sous || '', o.dest || null); };
    const L1 = 'W-901 ' + long(1), L2 = 'Absorbe W-902 ' + long(2), L3 = 'P9.1 ' + long(3), L4 = 'W-904 ' + 'y'.repeat(294);
    ins('W-901', L1.slice(0, 300), { doc: 'utl', rang: 1, ligne: L1 });
    ins('W-900', 'W-900 Maître', { doc: 'utl', rang: 2, ligne: 'W-900 Maître', sous: '  - ' + L2 });
    ins('W-902', L2.slice(0, 300), { etat: 'fusionnee', parent: 'W-900' });
    ins('P9.1', L3.slice(0, 300), { etat: 'validee', details: '- [x] ' + L3 + '\n  - sous-note archivée' });
    ins('W-904', L4, { doc: 'utl', rang: 3, ligne: L4 });                        // faisait vraiment 300 caractères
    ins('W-905', 'z'.repeat(300), { doc: 'utl', rang: 4, ligne: 'autre texte' });  // source qui ne correspond pas
    ins('Tbab1', 'b'.repeat(199) + 'c', { source: 'babillard', etat: 'validee', dest: 'delta' });
    ins('Tbab2', 'Titre court', { source: 'babillard', dest: 'alpha' });
    const md0 = T.generer('utl', { essai: true }).texte, nh = () => db.prepare('SELECT count(*) n FROM historique').get().n, h0 = nh();
    const e = T.reparerTextes();
    assert.ok(e.essai && e.wishlist_identique); assert.strictEqual(nh(), h0); assert.strictEqual(T.voir('W-901').tache.details, '');
    const r = T.reparerTextes({ appliquer: true });
    assert.deepStrictEqual([r.import_300, r.restaurees.map(x => x.id), r.completes, r.introuvables, r.commande_200, r.marquees.map(x => x.id)],
      [5, ['W-901', 'W-902', 'P9.1'], ['W-904'], ['W-905'], 1, ['Tbab1']]);
    assert.strictEqual(T.voir('W-901').tache.details, L1);
    assert.strictEqual(T.voir('W-902').tache.details, L2);
    assert.strictEqual(T.voir('P9.1').tache.details, L3 + '\n\n- [x] ' + L3 + '\n  - sous-note archivée');
    assert.strictEqual(T.voir('W-901').tache.titre, L1.slice(0, 300)); // le titre ne bouge pas
    assert.match(T.voir('W-901').historique.slice(-1)[0].note, /^texte complet restauré depuis la source d'import \(ligne de WISHLIST\.md, \d+ caractères/);
    assert.strictEqual(T.voir('W-901').historique.slice(-1)[0].qui, 'charlie');
    assert.match(T.voir('Tbab1').tache.sous, /texte coupé à 200 caractères par l'ancien bot\.js, fin perdue \(Charlie, /);
    assert.strictEqual(T.generer('utl', { essai: true }).texte, md0);
    const h1 = nh(), r2 = T.reparerTextes({ appliquer: true });
    assert.strictEqual(nh(), h1); assert.deepStrictEqual([r2.restaurees.length, r2.deja_restaurees.length, r2.marquees.length, r2.deja_marquees.length], [0, 3, 0, 1]);
    T.fermer(); delete process.env.GROK_TACHES_SANS_MD; process.env.GROK_TACHES_DB = DB;
  });


  cas('finir et bloquer par genie.js ; taches.js les refuse ; une seule dernière ligne, sans vitesse ; la suivante n\'est pas prise par le bot', () => {
    T.fermer();
    const S = path.join(DIR, 'suite-finir.db');
    const prevMd = process.env.GROK_TACHES_SANS_MD;
    process.env.GROK_TACHES_DB = S;
    process.env.GROK_TACHES_SANS_MD = '1';
    const fin = r => r.out.replace(/\s+$/, '').split('\n')[1];
    require('./genie.js').ecrireBot('vision', { role: 'specialiste:vision' }); // base neuve : le rôle unique du bot (T-000760)
    const a = T.ajouter({ projet: 'utl', titre: 'Alpha', demandeur: 'steve', destinataire: 'vision', source: 'chat' });
    const b = T.ajouter({ projet: 'utl', titre: 'Beta', demandeur: 'steve', destinataire: 'vision', source: 'chat' });
    T.changer(a.id, 'prendre', 'vision');
    let r = cli('finir', a.id, '--qui', 'vision', 'fait alpha');
    assert.strictEqual(r.code, 2, r.err); assert.match(r.err, /commande inconnue/);
    r = genieCli('finir', a.id, '--qui', 'vision', 'fait alpha');
    assert.strictEqual(r.code, 0, r.err);
    assert.strictEqual(fin(r), 'Tâche finie : arrête-toi. Genie te réveillera avec une autre tâche s\'il y en a une.');
    assert.ok(!/vitesse|prochaine/i.test(r.out), r.out);
    assert.strictEqual(T.voir(a.id).tache.etat, 'finie');
    assert.notStrictEqual(T.voir(b.id).tache.etat, 'en-cours', 'la suivante n\'est pas prise par le bot qui finit');
    r = cli('bloquer', b.id, '--qui', 'vision', '--raison', 'il manque le son');
    assert.strictEqual(r.code, 2, r.err); assert.match(r.err, /commande inconnue/);
    r = genieCli('bloquer', b.id, '--qui', 'vision', '--raison', 'il manque le son');
    assert.strictEqual(r.code, 0, r.err);
    assert.strictEqual(fin(r), 'Tâche bloquée : arrête-toi. Genie te réveillera avec une autre tâche s\'il y en a une.');
    assert.strictEqual(T.voir(b.id).tache.etat, 'bloquee');
    r = cli('prochaine', 'vision'); assert.strictEqual(r.code, 2); assert.match(r.err, /commande inconnue/);
    r = cli('vitesse', '--qui', 'vision'); assert.strictEqual(r.code, 2); assert.match(r.err, /commande inconnue/);
    T.fermer();
    if (prevMd === undefined) delete process.env.GROK_TACHES_SANS_MD; else process.env.GROK_TACHES_SANS_MD = prevMd;
    process.env.GROK_TACHES_DB = DB;
  });

  cas('scène : la bulle ✅ d\'une tâche prise devient ⚠️ bloqué quand la tâche est bloquée (T-000656)', () => {
    T.fermer();
    const P = path.join(DIR, 'bulle-bloquee.db');
    const prevMd = process.env.GROK_TACHES_SANS_MD;
    process.env.GROK_TACHES_DB = P;
    process.env.GROK_TACHES_SANS_MD = '1';
    require('./genie.js').ecrireBot('mark', { role: 'specialiste:mark' }); // base neuve : le rôle unique du bot (T-000760)
    const tache = T.ajouter({ projet: 'utl', titre: 'Une tâche qui bloque', demandeur: 'steve', destinataire: 'mark', source: 'chat' });
    let r = cli('prendre', tache.id, '--qui', 'mark');
    assert.strictEqual(r.code, 0, r.err);
    let b = T.bullesScene().find(x => x.bot === 'mark');
    assert.ok(b && b.type === 'pris' && /✅/.test(b.texte) && b.texte.includes(tache.id), 'prise : ✅ attendu : ' + JSON.stringify(b));
    r = genieCli('bloquer', tache.id, '--qui', 'mark', 'zone interdite');
    assert.strictEqual(r.code, 0, r.err);
    b = T.bullesScene().find(x => x.bot === 'mark');
    assert.ok(b, 'la bulle reste affichée, mais en alerte');
    assert.ok(!/✅/.test(b.texte), 'plus de crochet vert sur une tâche bloquée : ' + b.texte);
    assert.strictEqual(b.type, 'alerte', JSON.stringify(b));
    assert.match(b.texte, /^⚠️ bloqué /);
    assert.ok(b.texte.includes(tache.id), b.texte);
    T.fermer();
    if (prevMd === undefined) delete process.env.GROK_TACHES_SANS_MD; else process.env.GROK_TACHES_SANS_MD = prevMd;
    process.env.GROK_TACHES_DB = DB;
  });

  cas('compte-rendu ; la bulle ✅ vit autant que la passe (plus de poke : le bouton est retiré, l\'horloge de Genie envoie seule)', () => {
    T.fermer();
    const P = path.join(DIR, 'compte-rendu.db');
    const prevMd = process.env.GROK_TACHES_SANS_MD;
    process.env.GROK_TACHES_DB = P;
    process.env.GROK_TACHES_SANS_MD = '1';
    require('./genie.js').ecrireBot('alpha', { role: 'specialiste:alpha' }); // base neuve : le rôle unique du bot (T-000760)
    const tache = T.ajouter({ projet: 'utl', titre: 'Une seule', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
    assert.strictEqual(T.enregistrerPokeSteve, undefined); assert.strictEqual(T.pokeSteveActif, undefined);
    let r = cli('prendre', tache.id, '--qui', 'alpha');
    assert.strictEqual(r.code, 0, r.err);
    const ba = T.bullesScene().find(b => b.bot === 'alpha');
    assert.ok(ba && ba.type === 'pris', JSON.stringify(ba));
    assert.match(ba.texte, /✅/);
    assert.ok(ba.texte.includes(tache.id), ba.texte);
    r = genieCli('finir', tache.id, '--qui', 'alpha');
    assert.strictEqual(r.code, 0, r.err);
    assert.ok(!T.bullesScene().find(b => b.bot === 'alpha'), 'passe fermée : plus de bulle ✅ de tâche en cours');
    assert.match(r.out, /arrête-toi/);
    r = cli('compte-rendu', '--qui', 'alpha', 'rien', 'rien de nouveau');
    assert.strictEqual(r.code, 0, r.err);
    assert.match(r.out, /alpha rien/);
    r = cli('compte-rendu', '--qui', 'alpha', 'veille', 'ancien code');
    assert.strictEqual(r.code, 2, 'veille n\'est plus un code de compte rendu');
    T.fermer();
    if (prevMd === undefined) delete process.env.GROK_TACHES_SANS_MD; else process.env.GROK_TACHES_SANS_MD = prevMd;
    process.env.GROK_TACHES_DB = DB;
  });

  T.fermer();
  fs.rmSync(DIR, { recursive: true, force: true });
  console.log('test-taches : OK (' + ok + ' cas)');
})().catch(e => { console.error(e); try { T.fermer(); } catch (x) { /* rien */ } process.exit(1); });
