// Test : ressources (crédits des fournisseurs) et réglages dans classeur.db (ARCHITECTURE.md étape 1).
//   node Workshop/Core/test-ressources.js      (base, export et dossier de données d'essai dans %TEMP% ; les vrais fichiers ne sont jamais touchés)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const ENGINE = path.resolve(__dirname, '..', '..');
const empreinte = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = [path.join(require('./chemins.js').DONNEES_DEFAUT, 'INVENTAIRE-PERKS.json'), require('./chemins.js').CLASSEUR, path.join(require('./chemins.js').DONNEES_DEFAUT, 'vision.json')];
const avant = VRAIS.map(empreinte);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'test-ressources-'));
const PERKS = path.join(DIR, 'perks.json');
fs.writeFileSync(PERKS, JSON.stringify({ mis_a_jour: '2026-11-19', a_ajouter: ['FAL'], fournisseurs: [
  { nom: 'Rodin (Hyper3D)', outil_lie: 'Catalogue', outils: ['Catalogue'], solde_total: 3.5, expiration_abonnement: 'se termine le 2026-11-20', reserve_voulue: 50, cout_mesure: '0,5 par objet', debloque: true },
  { nom: 'Tripo', outil_lie: 'Crazy Threads', solde_total: 2810, expiration: 'environ 2099-11-26', notes: 'promo' }] }));
fs.writeFileSync(path.join(DIR, 'vision.json'), JSON.stringify({ titre: 'Jeu d\'essai', jam_fin: '2026-12-18' }));
Object.assign(process.env, { GROK_CLASSEUR_DB: path.join(DIR, 'classeur.db'), GROK_CLASSEUR_SANS_EXPORT: '1', GROK_PERKS: PERKS, GROK_DONNEES: DIR, GROK_TACHES_DB: path.join(DIR, 'taches.db') });
const R = require('./ressources.js'), C = require('./classeur.js');
let ok = 0; const cas = n => { ok++; console.log('ok   ' + n); };
try {
  const l = R.lister();
  assert.deepStrictEqual(l.map(r => r.nom), ['Rodin (Hyper3D)', 'Tripo']);
  assert.strictEqual(l[1].solde, 2810); assert.deepStrictEqual(l[1].outils, ['Crazy Threads']); assert.strictEqual(l[0].reserve, 50); assert.ok(l[0].jours < 0 && l[1].jours > 0);
  assert.deepStrictEqual(R.reglage('ressources.a_ajouter'), ['FAL']);
  assert.strictEqual(R.reglage('projet.vision').titre, 'Jeu d\'essai');
  cas('reprise unique : INVENTAIRE-PERKS.json et vision.json entrent dans classeur.db (version 4)');
  assert.ok(C.ouvrir().prepare('PRAGMA user_version').get().user_version >= 4); // 4 = ressources ; 5 = composition des personnages

  fs.writeFileSync(PERKS, '{"fournisseurs":[{"nom":"Intrus","solde_total":1}]}'); // l'export modifié à la main n'est plus jamais relu
  require('./classeur.js').fermer(); delete require.cache[require.resolve('./ressources.js')];
  const R2 = require('./ressources.js');
  assert.deepStrictEqual(R2.lister().map(r => r.nom), ['Rodin (Hyper3D)', 'Tripo']);
  cas('l\'export n\'est jamais relu comme source (un intrus écrit à la main est ignoré)');

  const m = R2.modifier('tripo', { solde: 2755 }, 'Golf', 'deux générations');
  assert.strictEqual(m.change, true); assert.deepStrictEqual(m.champs, ['solde', 'solde_lu_le']);
  const v = R2.voir('Tripo');
  assert.deepStrictEqual(v.historique.map(h => [h.qui, h.champ, h.avant, h.apres]).slice(0, 2), [['importation', 'creation', null, '2810'], ['golf', 'solde', '2810', '2755']]);
  assert.strictEqual(R2.modifier('Tripo', { solde: 2755 }, 'golf').change, false);
  const ex = JSON.parse(fs.readFileSync(PERKS, 'utf8'));
  assert.strictEqual(ex.fournisseurs.find(f => f.nom === 'Tripo').solde_total, 2755); assert.match(ex['_lisez-moi'], /NE PAS MODIFIER/);
  cas('modifier : historique (qui, avant, après, note), date de lecture du solde, export réécrit ; rien à changer = rien écrit');

  assert.throws(() => R2.modifier('Tripo', { solde: 1 }), /--qui requis/);
  assert.throws(() => R2.modifier('Inconnu', { solde: 1 }, 'steve'), /ressource inconnue/);
  assert.throws(() => R2.modifier('Tripo', { couleur: 'rouge' }, 'steve'), /champ inconnu/);
  assert.throws(() => R2.modifier('Tripo', { solde: 'beaucoup' }, 'steve'), /un nombre/);
  assert.throws(() => C.ouvrir().prepare("DELETE FROM ressources WHERE id = 'tripo'").run(), /ne s'efface pas/);
  assert.throws(() => C.ouvrir().prepare('UPDATE historique_ressources SET qui = ?').run('x'), /ne change pas/);
  cas('refus : sans --qui, inconnue, champ inconnu, solde non numérique ; ni effacement ni retouche de l\'historique');

  const P = R2.perks();
  assert.strictEqual(P.ok, true);
  const t = P.fournisseurs.find(f => f.nom === 'Tripo');
  assert.deepStrictEqual([t.solde, t.outil_lie, t.expiration], [2755, 'Crazy Threads', '2099-11-26']);
  const fo = require('./fournisseurs.js');
  cas('perks() : la forme lue par la liste de tâches, le Catalogue et fournisseurs.js');

  R2.regler('projet.vision', { titre: 'Autre' }, 'steve'); assert.strictEqual(R2.reglage('projet.vision').titre, 'Autre');
  cas('réglages : regler puis reglage');
  void fo;
} catch (e) { console.error('ÉCHEC : ', e); process.exitCode = 1; }
finally {
  try { require('./classeur.js').fermer(); } catch (e) { /* rien */ }
  assert.deepStrictEqual(VRAIS.map(empreinte), avant, 'les vrais fichiers ne doivent pas bouger');
  if (!process.exitCode) console.log('ok   vrais classeur.db, INVENTAIRE-PERKS.json, vision.json : intacts\n' + (ok + 1) + ' cas ok');
}
