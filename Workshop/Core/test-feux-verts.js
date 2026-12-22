// Feux verts de Steve (palier autorisé dans la liste de tâches) -> taches.db (v5, table feux_verts) : note sur la tâche du bot, `mes` le montre,
// la base seule fait foi (l'ancienne copie JSON des autorisations a été retirée au ménage du 22 nov. 2026). Base et Prophetie TEMPORAIRES.
//   node Workshop/Core/test-feux-verts.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'feux-verts-test-'));
const PROPH = path.join(DIR, 'Prophetie'); fs.mkdirSync(PROPH);
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1', GROK_PALIERS: PROPH, GROK_DONNEES: DIR });
// Config d'essai : le responsable des paliers est réglé dans la config (jamais dans le code) ; sans config, le défaut du programme est le rôle « charge ».
process.env.WORKSHOP_CONFIG = path.join(DIR, 'workshop.json'); fs.writeFileSync(process.env.WORKSHOP_CONFIG, JSON.stringify({ responsablePaliers: 'delta' }));
const T = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : dans cette base temporaire, alpha et delta tiennent chacun un rôle unique ;
// « pour: 'delta' » est traduit en son rôle à l'ajout, et sa tâche de suivi apparaît dans son mes.
for (const [b, r] of [['alpha', 'specialiste:alpha'], ['delta', 'specialiste:paliers']]) require('./genie.js').ecrireBot(b, { role: r });
const VRAI = require('./chemins.js').DONNEES_DEFAUT;
const empreinte = f => { try { return require('crypto').createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const vrais = ['taches.db', 'paliers.json'].map(n => [n, empreinte(path.join(VRAI, n))]);
const tAlpha = T.ajouter({ projet: 'utl', titre: 'Le train : wagons et quai', demandeur: 'steve', destinataire: 'alpha', source: 'chat', id: undefined });
fs.writeFileSync(path.join(PROPH, 'paliers.json'), JSON.stringify({ projet: 'Underground Trash Life', paliers: [
  { id: 'U1', statut: 'jaune', nom: 'Une nuit' }, { id: 'U2', statut: 'rouge', nom: 'La ville la nuit', taches: [] },
  { id: 'U4', statut: 'rouge', nom: 'Le train', taches: [{ id: tAlpha.id, nom: 'wagons' }, { id: 'P9.99', nom: 'inconnue' }] },
  { id: 'U5', statut: 'rouge', nom: 'Finition' }] }));
const D = require('./liste.js');
const code = (fn, s) => { try { fn(); } catch (e) { assert.strictEqual(e.statut, s, e.message); return e; } assert.fail('aurait dû échouer'); };
let ok = 0; const cas = (n, f) => { f(); ok++; console.log('  ok  ' + n); };

cas('défaut neutre : sans config, le responsable des paliers est le rôle « charge » ; la config le remplace', () => {
  const lire = cfg => { const f = path.join(DIR, 'cfg-' + Math.random().toString(36).slice(2) + '.json'); fs.writeFileSync(f, JSON.stringify(cfg)); return spawnSync(process.execPath, ['-e', "console.log(require('./liste.js').RESPONSABLE_PALIERS)"], { cwd: __dirname, env: Object.assign({}, process.env, { WORKSHOP_CONFIG: f }), encoding: 'utf8' }).stdout.trim(); };
  assert.strictEqual(lire({}), 'charge'); assert.strictEqual(lire({ responsablePaliers: 'specialiste:paliers' }), 'specialiste:paliers'); assert.strictEqual(D.RESPONSABLE_PALIERS, 'delta');
});
cas('palier sans tâche dans la base : feu vert = tâche de Steve pour Delta (dans son mes), aucun fichier JSON écrit à côté', () => {
  const r = D.autoriserPalier('U2'); assert.ok(r.ok); assert.strictEqual(r.entree.bot, 'delta');
  const t = T.voir(r.entree.tache); assert.deepStrictEqual([t.tache.role, t.tache.demandeur, t.tache.projet, t.tache.etat], ['specialiste:paliers', 'steve', 'utl', 'envoyee']);
  assert.match(t.tache.titre, /^Feu vert de Steve : palier U2 — La ville la nuit autorisé/);
  assert.ok(t.historique.some(h => h.action === 'feu-vert' && h.qui === 'steve'));
  assert.ok(!fs.existsSync(path.join(PROPH, 'autorisations.json')), 'plus de copie JSON des autorisations');
  const m = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'mes', '--qui', 'delta'], { env: process.env, encoding: 'utf8' });
  assert.match(m.stdout, new RegExp(r.entree.tache + ' .*Feu vert de Steve : palier U2')); assert.match(m.stdout, /Feux verts de Steve sur tes tâches ouvertes \(1\)/);
  code(() => D.autoriserPalier('U2'), 409); code(() => D.autoriserPalier('U1'), 409); code(() => D.autoriserPalier('U9'), 404);
});
cas('palier avec tâches connues : note « Feu vert de Steve » sur chacune (sous-ligne + historique), pas de nouvelle tâche', () => {
  const n = T.liste({ etat: 'tout' }).length, r = D.autoriserPalier('U4');
  assert.strictEqual(r.entree.tache, tAlpha.id); assert.strictEqual(r.entree.bot, 'alpha'); assert.strictEqual(T.liste({ etat: 'tout' }).length, n);
  const v = T.voir(tAlpha.id); assert.match(v.tache.sous, /Feu vert de Steve : palier U4 — Le train autorisé \(FV-\d{4}\)/); assert.ok(v.historique.some(h => h.action === 'feu-vert'));
  const m = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), 'mes', '--qui', 'alpha'], { env: process.env, encoding: 'utf8' });
  assert.match(m.stdout, new RegExp('Feux verts de Steve sur tes tâches ouvertes \\(1\\)[\\s\\S]*\\[' + tAlpha.id + '\\]'));
});
cas('lecteurs : D.autorisations() (page de la liste de tâches, /api/etat) lit la base, même forme {palier, le, par} + tâche', () => {
  const a = D.autorisations(); assert.ok(a.ok, a.erreur);
  assert.deepStrictEqual(a.autorisations.map(x => [x.palier, x.par, !!x.tache]), [['U2', 'Steve (Workshop)', true], ['U4', 'Steve (Workshop)', true]]);
});
cas('un vieux fichier JSON d\'autorisations posé à la main est ignoré : la base seule fait foi', () => {
  fs.writeFileSync(path.join(PROPH, 'autorisations.json'), JSON.stringify([{ palier: 'U5', le: '2026-11-19T10:00:00-05:00', par: 'Steve (Atelier)' }]));
  const n = T.feuxVerts().length, a = D.autorisations(); assert.ok(a.ok, a.erreur);
  assert.strictEqual(T.feuxVerts().length, n); assert.ok(!a.autorisations.some(x => x.palier === 'U5'));
});
cas('un feu vert ne s\'efface ni ne change (base append-only) ; vrais fichiers intacts', () => {
  const db = T.ouvrir(); assert.throws(() => db.exec('DELETE FROM feux_verts'), /ne s'efface pas/); assert.throws(() => db.exec("UPDATE feux_verts SET texte = 'x'"), /ne change plus/);
  assert.deepStrictEqual(vrais.map(([n]) => [n, empreinte(path.join(VRAI, n))]), vrais);
});
T.fermer();
console.log('test-feux-verts : OK (' + ok + ' cas)');
