// Affichage court de mes (Steve, 28 nov. 2026) : par défaut 8 tâches en ligne courte + total par état ;
// les réponses de Steve : le nombre et les 5 plus récentes. --tout et --json gardent l'affichage complet.
//   node Workshop/Core/test-mes-court.js
// Base d'essai dans %TEMP% (GROK_TACHES_DB) : jamais la vraie base.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mes-court-'));
Object.assign(process.env, {
  GROK_DONNEES: DIR, GROK_TACHES_DB: path.join(DIR, 'taches.db'),
  GROK_TACHES_EXPORT: path.join(DIR, 'export.json'), GROK_TACHES_SANS_MD: '1'
});
for (const k of ['GROK_RACINE', 'GROK_ACCUEIL_URL', 'GROK_WEBHOOKS', 'GROK_REVEILS']) delete process.env[k];
const T = require('./taches.js');
// Une tâche ne porte plus un nom de bot (T-000760) : chaque bot nommé ici tient un rôle unique specialiste:<nom>,
// et « destinataire: '<nom>' » est traduit en ce rôle à l'ajout (base temporaire).
require('./genie.js').ecrireBot('alpha', { role: 'specialiste:alpha' });
const ICI = __dirname;
const cli = (...args) => {
  const r = spawnSync(process.execPath, [path.join(ICI, 'taches.js'), ...args], { encoding: 'utf8', env: process.env });
  return { code: r.status, out: (r.stdout || '').replace(/\r\n/g, '\n'), err: r.stderr || '' };
};
const lignesTaches = s => s.split('\n').filter(l => /^(⚡ URGENT )?(T-|W-|CAM-|P1\.)/.test(l) || /^(⚡ URGENT )?[A-Z0-9][\w.-]* (envoyee|recue|en-cours|bloquee) : /.test(l));
const ids = s => lignesTaches(s).map(l => l.replace(/^⚡ URGENT /, '').split(' ')[0]);
let n = 0; const cas = nom => { n++; console.log('  ok  ' + nom); };

const nouvelle = (pour, titre, extra) => T.ajouter(Object.assign({ projet: 'grok-engine', titre, demandeur: 'steve', destinataire: pour, source: 'chat' }, extra || {}));

// 12 tâches : 1 en cours, 2 urgentes à prendre, 8 normales à prendre, 1 bloquée
const enCours = nouvelle('alpha', 'Déjà en cours, à finir');
T.changer(enCours.id, 'prendre', 'alpha');
const u1 = nouvelle('alpha', 'Urgent un : ' + 'corps '.repeat(40), { priorite: 'haute' });
const u2 = nouvelle('alpha', 'Urgent deux', { priorite: 'haute' });
const normales = [];
for (let i = 1; i <= 8; i++) normales.push(nouvelle('alpha', 'Normale ' + i + ' avec un long détail', { details: 'CORPS-COMPLET-' + i + ' ' + 'x'.repeat(200) }));
const bloquee = nouvelle('alpha', 'Bloquée en attendant une réponse');
T.changer(bloquee.id, 'bloquer', 'alpha', 'attend Steve');
// 8 réponses de Steve, plus anciennes d'abord (reponses les range par date)
for (let i = 1; i <= 8; i++) {
  const q = T.questionBot({ de: 'Alpha', question: 'Question numéro ' + i + ' ?', options: ['Oui', 'Non'] });
  T.repondre(q.id, 'choix:1', 'steve');
}

const r = cli('mes', '--qui', 'alpha');
assert.strictEqual(r.code, 0, r.err);
const L = ids(r.out);
assert.ok(L.length <= 8, 'au plus 8 tâches : ' + L.length + '\n' + r.out);
assert.strictEqual(L.length, 8);
assert.strictEqual(L[0], enCours.id, 'en cours d\'abord : ' + L.join(','));
assert.ok(L.includes(u1.id) && L.includes(u2.id), 'les urgentes sont dans les 8 : ' + L.join(','));
assert.ok(!L.includes(bloquee.id), 'la bloquée n\'est pas dans les 8 (rang plus bas) : ' + L.join(','));
assert.match(r.out, /12 tâches : 1 en cours, 10 à prendre, 1 bloquée\./);
assert.match(r.out, /Les 8 premières \(en cours et urgentes d'abord\)/);
assert.match(r.out, /taches\.js mes --qui alpha --tout/);
assert.match(r.out, /taches\.js voir <id>/);
assert.ok(r.out.includes('⚡ URGENT ' + u1.id + ' envoyee :'), r.out);
assert.doesNotMatch(r.out, /CORPS-COMPLET/);
assert.ok(!r.out.includes('corps '.repeat(20)), 'le titre long est coupé');
cas('défaut : 8 tâches max, en cours et urgentes d\'abord, ligne courte, total par état, commande --tout et voir');

assert.match(r.out, /Réponses de Steve à lire \(8\), les 5 plus récentes/);
const qLignes = r.out.split('\n').filter(l => /^\s+Q-\d+/.test(l));
assert.strictEqual(qLignes.length, 5);
assert.ok(qLignes.some(l => /Question numéro 8/.test(l)), 'la plus récente apparaît : ' + qLignes.join('\n'));
assert.ok(!qLignes.some(l => /Question numéro 1 \?/.test(l)), 'la plus ancienne est omise : ' + qLignes.join('\n'));
assert.match(r.out, /Les autres : taches\.js reponses --qui alpha/);
cas('réponses : le nombre (8) et les 5 plus récentes seulement');

const tout = cli('mes', '--qui', 'alpha', '--tout');
assert.strictEqual(tout.code, 0, tout.err);
const Lt = ids(tout.out);
assert.strictEqual(Lt.length, 12, ' --tout montre les 12 : ' + Lt.join(','));
assert.ok(Lt.includes(bloquee.id));
assert.match(tout.out, new RegExp(enCours.id + ' grok-engine en-cours @specialiste:alpha \\(alpha\\) :'));
assert.ok(tout.out.split('\n').filter(l => /^\s+Q-\d+/.test(l)).length === 8, ' --tout montre les 8 réponses');
assert.doesNotMatch(tout.out, /Les 8 premières/);
cas('--tout : l\'ancien affichage, toutes les tâches et toutes les réponses');

const j = JSON.parse(cli('mes', '--qui', 'alpha', '--json').out);
assert.strictEqual(j.length, 12);
assert.strictEqual(j[0].id, enCours.id);
assert.ok(j.filter(t => t.priorite === 1).every(t => t.urgent === true));
cas('--json : la liste complète, comme avant (12 tâches)');

const vide = cli('mes', '--qui', 'inconnu');
assert.match(vide.out, /\(aucune\)/);
assert.ok(vide.out.trim().endsWith('(aucune)'), vide.out);
assert.doesNotMatch(vide.out, /Les 8 premières/);
cas('aucune tâche : « (aucune) », pas de total');

console.log(n + ' cas OK : mes est court par défaut, --tout et --json gardent l\'affichage complet');
T.fermer();
