// Tests du piton « ⚡ Wish urgent » (taches.js souhait --urgent, mes « ⚡ URGENT »). Base TEMPORAIRE (GROK_TACHES_DB dans %TEMP%) :
// la vraie taches.db n'est jamais ouverte (empreinte vérifiée).   node Workshop/Core/test-urgent.js
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const { spawnSync } = require('child_process');

const VRAI = require('./chemins.js').DONNEES_DEFAUT;
const hash = f => { try { return crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex'); } catch (e) { return 'absent'; } };
const VRAIS = ['taches.db', 'taches.db-wal', 'taches-export.json'].map(n => path.join(VRAI, n)), avant = VRAIS.map(hash);
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'urgent-test-'));
Object.assign(process.env, { GROK_TACHES_DB: path.join(DIR, 'taches.db'), GROK_TACHES_EXPORT: path.join(DIR, 'taches-export.json'), GROK_TACHES_SANS_MD: '1' });
const T = require('./taches.js');

let ok = 0;
function cas(nom, fn) { fn(); ok++; console.log('  ok  ' + nom); }
const code = (fn, c) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); return e; } assert.fail('aurait dû échouer'); };
const cli = (...a) => { const r = spawnSync(process.execPath, [path.join(__dirname, 'taches.js'), ...a], { env: process.env, encoding: 'utf8' }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() }; };
const voir = id => T.voir(id);

// Alpha et India tiennent un rôle unique (T-000760) : « destinataire: 'alpha' » est traduit en ce rôle à l'ajout (aucun nom stocké).
for (const b of ['alpha', 'india']) require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b });
const A = T.ajouter({ projet: 'utl', titre: 'Carte du quartier sur la touche M : vue figée du quartier, flèche du joueur et lieux déjà visités', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });
const B = T.ajouter({ projet: 'utl', titre: 'Sons des armes : batte, pistolet, fusil à pompe et mitraillette', demandeur: 'steve', destinataire: 'india', source: 'chat', priorite: 'basse' });
T.ajouter({ projet: 'utl', titre: 'Le HUD en jeu montre toujours l\'argent du joueur et l\'objectif du job', demandeur: 'steve', destinataire: 'alpha', source: 'chat' });

cas('sans --urgent : rien ne change (priorité de Genie, pas de champ urgent)', () => {
  const r = T.souhait({ idee: 'Une météo dynamique avec pluie et brouillard dans la rue', de: 'steve', par: 'alpha', pour: 'alpha', projet: 'utl' });
  assert.strictEqual(r.resultat, 'nouvelle'); assert.strictEqual(r.urgent, undefined); assert.strictEqual(voir(r.id).tache.priorite, 2);
  assert.ok(!voir(r.id).historique.some(h => /urgent/i.test(h.note || '')));
  code(() => T.souhait({ idee: 'x y z', de: 'steve', par: 'alpha', urgent: 'oui' }), 2);
});

cas('nouvelle tâche urgente : priorité 1 + raison « ⚡ Wish urgent (Steve) » ; urgent:true en sortie', () => {
  const r = T.souhait({ idee: 'Un écran de chargement animé avec le logo du studio', de: 'steve', par: 'alpha', pour: 'alpha', projet: 'utl', urgent: true });
  assert.deepStrictEqual([r.resultat, r.urgent, r.priorite], ['nouvelle', true, 1], JSON.stringify(r));
  assert.strictEqual(voir(r.id).tache.priorite, 1);
  assert.ok(voir(r.id).historique.some(h => h.qui === 'genie' && h.note.includes('⚡ Wish urgent (Steve)')));
});

cas('fusion urgente dans une tâche normale : elle passe en priorité 1 (historique genie)', () => {
  assert.strictEqual(voir(A.id).tache.priorite, 2);
  const r = T.souhait({ idee: 'Carte du quartier sur la touche M avec la flèche du joueur et les lieux visités', de: 'steve', par: 'assistant', projet: 'utl', urgent: true });
  assert.deepStrictEqual([r.resultat, r.cible, r.urgent], ['fusionnee', A.id, true], JSON.stringify(r));
  assert.strictEqual(voir(A.id).tache.priorite, 1);
  assert.ok(voir(A.id).historique.some(h => h.qui === 'genie' && h.action === 'prioriser' && h.note.includes('2 -> 1') && h.note.includes('⚡ Wish urgent')));
});

cas('complément urgent : la tâche visée passe en priorité 1', () => {
  let r = T.souhait({ idee: 'Sons des armes : ajouter un écho plus fort pour le fusil à pompe dans les ruelles étroites et les tunnels', de: 'steve', par: 'india', urgent: true });
  if (r.resultat === 'question') { // Genie hésite : Steve répond « Ajouter en note » ; l'urgence gardée dans la question s'applique
    assert.strictEqual(r.question.souhait.urgent, true); assert.strictEqual(voir(B.id).tache.priorite, 3, 'rien avant la réponse');
    r = T.repondre(r.id, 'noter:' + B.id, 'steve');
  }
  assert.deepStrictEqual([r.resultat, r.cible, r.urgent], ['ajoutee', B.id, true], JSON.stringify(r));
  assert.strictEqual(voir(B.id).tache.priorite, 1);
  assert.ok(voir(B.id).historique.some(h => h.action === 'prioriser' && h.note.includes('3 -> 1')));
});

cas('question de Genie : urgent gardé dans le souhait mémorisé, appliqué à la réponse', () => {
  const r = T.souhait({ idee: 'Un thème sonore pour l\'écran titre', de: 'steve', par: 'assistant', urgent: true });
  assert.deepStrictEqual([r.resultat, r.urgent, r.question.souhait.urgent], ['question', true, true]);
  const r2 = T.repondre(r.id, 'projet:utl', 'steve'); assert.deepStrictEqual([r2.resultat, r2.urgent], ['nouvelle', true], JSON.stringify(r2)); // plus de « quel bot ? »
  assert.strictEqual(voir(r2.id).tache.priorite, 1);
});

cas('mes : urgentes d\'abord, « ⚡ URGENT » en tête de ligne ; urgent:true en JSON ; les autres lignes inchangées', () => {
  const x = cli('mes', '--qui', 'alpha'); assert.strictEqual(x.code, 0, x.err);
  const L = x.out.split('\n').filter(l => /^(⚡ URGENT )?T-/.test(l));
  assert.ok(L[0].startsWith('⚡ URGENT ' + A.id + ' ') || L[0].startsWith('⚡ URGENT T-'), L[0]);
  const k = L.findIndex(l => !l.startsWith('⚡ URGENT')); assert.ok(k > 0 && L.slice(k).every(l => /^T-\d{6} /.test(l)), x.out);
  assert.ok(L.some(l => l.startsWith('⚡ URGENT ' + A.id + ' envoyee :')), L.join('\n'));
  const j = JSON.parse(cli('mes', '--qui', 'alpha', '--json').out);
  assert.ok(j.filter(t => t.priorite === 1).every(t => t.urgent === true)); assert.ok(j.filter(t => t.priorite !== 1).every(t => !('urgent' in t)));
  const s = cli('souhait', 'Un mini-jeu de fléchettes dans le bar du quartier', '--de', 'steve', '--par', 'alpha', '--role', 'specialiste:alpha', '--projet', 'utl', '--urgent', '--json');
  assert.strictEqual(s.code, 0, s.err); const js = JSON.parse(s.out); assert.deepStrictEqual([js.urgent, voir(js.id).tache.priorite], [true, 1]);
});

T.fermer();
assert.deepStrictEqual(VRAIS.map(hash), avant, 'la vraie taches.db a changé');
console.log('test-urgent : OK (' + ok + ' cas) — base d\'essai dans ' + DIR);
