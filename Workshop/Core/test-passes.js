// Tests des passes : une tâche, une passe vivante (Steve, 27 nov. 2026, 15 h 09).
// Base d'essai dans %TEMP% (GROK_TACHES_DB) : jamais Babillard/Prophetie/taches.db ; faux webhooks sur 127.0.0.1 (jamais .keys/webhooks) ;
// lanceurs essayés avec un faux « claude » / « grok » en tête du PATH (aucune vraie passe ne part).
//   node Workshop/Core/test-passes.js
// Preuves : deux réveils simultanés sur la même tâche -> le second est refusé ; un envoi de l'horloge pendant une passe vivante répond
// « passe en cours » et n'écrit rien ; un bail échu libère la tâche ; les lanceurs refusent sans passe vivante (code 3) ;
// mutation : sans la garde « passe en cours » de taches.js, ce test échoue (copie du noyau dans %TEMP%, jamais le vrai fichier).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const { spawn, spawnSync } = require('child_process');

const ICI = __dirname;
const MUTANT = process.env.PASSES_MUTANT === '1'; // copie mutée du noyau : seulement les preuves de la base (ni lanceurs, ni nouvelle mutation)
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'passes-'));
const DB = path.join(DIR, 'taches.db'), EXPORT = path.join(DIR, 'taches-export.json'), WH = path.join(DIR, 'webhooks');
fs.mkdirSync(WH);
const ENV = Object.assign({}, process.env, { GROK_DONNEES: DIR, GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: EXPORT, GROK_TACHES_SANS_MD: '1', GROK_WEBHOOKS: WH });
for (const k of ['GROK_RACINE', 'GROK_TACHES_SANS_EXPORT', 'GROK_ACCUEIL_URL']) delete ENV[k];
for (const k of ['GROK_RACINE', 'GROK_TACHES_SANS_EXPORT', 'GROK_ACCUEIL_URL']) delete process.env[k];
Object.assign(process.env, { GROK_DONNEES: DIR, GROK_TACHES_DB: DB, GROK_TACHES_EXPORT: EXPORT, GROK_TACHES_SANS_MD: '1', GROK_WEBHOOKS: WH });
const T = require('./taches.js');
const RV = require('./genie.js');
const SB = require('./statut-bots.js');

let nCas = 0;
const cas = nom => { nCas++; console.log('  ok  ' + nom); };
const res = r => ({ code: r.status, out: r.stdout || '', err: r.stderr || '' });
const tc = (args, plus) => res(spawnSync(process.execPath, [path.join(ICI, 'taches.js'), ...args], { encoding: 'utf8', env: Object.assign({}, ENV, plus || {}) }));
const gc = (args, plus) => res(spawnSync(process.execPath, [path.join(ICI, 'genie.js'), ...args], { encoding: 'utf8', env: Object.assign({}, ENV, plus || {}) }));
const ry = args => res(spawnSync(process.execPath, [path.join(ICI, 'genie.js'), 'passe-permise', ...args], { encoding: 'utf8', env: ENV }));
const tcAsync = args => new Promise(ok => {
  const p = spawn(process.execPath, [path.join(ICI, 'taches.js'), ...args], { env: ENV });
  let out = '', err = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { err += d; });
  p.on('close', code => ok({ code, out, err }));
});
const code = (fn, c, re) => { try { fn(); } catch (e) { assert.strictEqual(e.code_sortie, c, e.message); if (re) assert.match(e.message, re); return e; } assert.fail('aurait dû échouer'); };
// Une tâche ne porte plus un nom de bot (T-000760) : « la tâche d'Alpha » = une tâche de son rôle unique (specialiste:alpha).
const roleDe = b => { require('./genie.js').ecrireBot(b, { role: 'specialiste:' + b }); return 'specialiste:' + b; };
const nouvelle = (pour, titre) => { const t = T.ajouter({ projet: 'grok-engine', titre: titre || 'Essai ' + pour, demandeur: 'steve', role: roleDe(pour), source: 'chat' }); return t.id; };
const db = () => T.ouvrir();
const passesDe = tache => db().prepare('SELECT * FROM passes WHERE tache = ? ORDER BY n').all(tache);
const idPasse = out => { const m = /PASSE (P-\d{6}) ouverte/.exec(out); assert.ok(m, 'pas de ligne PASSE : ' + out); return m[1]; };
// Ce qui serait « commité » par un réveil : l'export suivi par git, l'historique, les passes, l'état des tâches.
const empreinte = () => ({
  export: fs.existsSync(EXPORT) ? fs.readFileSync(EXPORT, 'utf8') : '',
  historique: db().prepare('SELECT COUNT(*) n FROM historique').get().n,
  passes: db().prepare('SELECT COUNT(*) n, COALESCE(MAX(bail), \'\') b FROM passes').get(),
  taches: db().prepare('SELECT group_concat(id || \':\' || etat || \':\' || maj, \',\') s FROM taches').get().s,
});

(async () => {
  // ---------- Schéma ----------
  const t0 = nouvelle('alpha', 'Schéma');
  assert.ok(db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'passes'").get(), 'table passes');
  assert.ok(db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'passes_une_ouverte'").get(), 'index unique partiel');
  const p0 = T.changer(t0, 'prendre', 'alpha').passe;
  assert.ok(p0 && /^P-\d{6}$/.test(p0.id) && p0.vivante && p0.bot === 'alpha' && p0.tache === t0, JSON.stringify(p0));
  assert.ok(!('passe' in JSON.parse(JSON.stringify(T.voir(t0).tache))), 'la passe ne s\'ajoute pas au JSON de la tâche');
  assert.throws(() => db().exec('DELETE FROM passes'), /ne s'efface pas/);
  assert.throws(() => db().prepare("INSERT INTO passes (id, bot, tache, debut, bail) VALUES ('P-X', 'alpha', ?, 'x', '2999')").run(t0), /UNIQUE/); // deux passes ouvertes : SQLite refuse aussi
  T.changer(t0, 'finir', 'alpha');
  assert.deepStrictEqual(passesDe(t0).map(p => [p.motif, !!p.fin]), [['finir', true]]);
  assert.throws(() => db().prepare('UPDATE passes SET bail = ? WHERE tache = ?').run('2999', t0), /déjà fermée/);
  cas('schéma : table passes, prendre ouvre la passe (même transaction), finir la ferme ; jamais effacée, fermée = figée');

  // ---------- Preuve 1 : deux réveils simultanés sur la même tâche ----------
  const t1 = nouvelle('alpha', 'W-197 bis');
  T.fermer();
  const duo = await Promise.all([tcAsync(['prendre', t1, '--qui', 'alpha']), tcAsync(['prendre', t1, '--qui', 'alpha'])]);
  const gagnant = duo.find(r => r.code === 0), perdant = duo.find(r => r.code !== 0);
  assert.ok(gagnant && perdant, 'un seul doit passer : ' + JSON.stringify(duo));
  assert.strictEqual(perdant.code, 4, perdant.err);
  assert.match(perdant.err, /passe en cours/, 'second réveil : ' + perdant.err);
  const P1 = idPasse(gagnant.out);
  assert.strictEqual(passesDe(t1).length, 1, 'une seule passe sur la tâche');
  assert.strictEqual(T.voir(t1).historique.filter(h => h.action === 'prendre').length, 1);
  assert.strictEqual(ry(['alpha', P1]).code, 0);
  assert.strictEqual(ry(['alpha', 'P-999999']).code, 3);
  // Même course sur une tâche déjà en cours sans passe (d'avant le 27 nov.) : deux « reprendre » simultanés
  const tv = nouvelle('vision', 'Ancienne en cours'); T.changer(tv, 'prendre', 'vision');
  db().prepare("UPDATE passes SET fin = ?, motif = 'essai-ancienne' WHERE tache = ? AND fin IS NULL").run(new Date().toISOString(), tv);
  T.fermer();
  const duo2 = await Promise.all([tcAsync(['reprendre', tv, '--qui', 'vision']), tcAsync(['reprendre', tv, '--qui', 'vision'])]);
  assert.deepStrictEqual(duo2.map(r => r.code).sort(), [0, 4], JSON.stringify(duo2));
  assert.match(duo2.find(r => r.code === 4).err, /passe en cours/, 'second reprendre : ' + JSON.stringify(duo2));
  assert.strictEqual(passesDe(tv).filter(p => !p.fin).length, 1);
  cas('deux réveils simultanés sur la même tâche (prendre, reprendre) : le second est refusé « passe en cours », une seule passe');

  // ---------- Preuve 2 : envoi de l'horloge pendant une passe vivante ----------
  let recus = 0;
  const srv = http.createServer((q, s) => { q.resume(); q.on('end', () => { recus++; s.writeHead(200); s.end('{}'); }); });
  await new Promise(o => srv.listen(0, '127.0.0.1', o));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  for (const b of ['alpha', 'bravo']) fs.writeFileSync(path.join(WH, b + '.json'), JSON.stringify({ url, cle: 'essai' }));
  try {
    nouvelle('bravo', 'Travail de Bravo'); T.fermer(); // un bot sans travail n'est plus réveillé (28 nov. 2026)
    const avant = empreinte();
    const rv = await RV.envoyerTache('alpha', 'essai');
    assert.deepStrictEqual([rv.etat, rv.passe, rv.tache, recus], ['passe-en-cours', P1, t1, 0]);
    assert.match(RV.phrase(rv), /passe en cours/);
    const tous = await RV.tic();
    assert.deepStrictEqual(tous.map(x => x.bot + ' ' + x.etat).sort(), ['alpha passe-en-cours', 'bravo envoye']);
    assert.strictEqual(recus, 1, 'seule Bravo (sans passe) reçoit sa tâche');
    // Côté bot : le bandeau dit « passe en cours » ; une autre session qui tente de prendre est refusée, rien n'est écrit
    const t2 = nouvelle('alpha', 'Suivante'); T.fermer();
    const avant2 = empreinte();
    let r = tc(['mes', '--qui', 'alpha'], { GROK_TACHES_DB: '' });
    assert.strictEqual(r.code, 0, r.err);
    assert.match(r.out, new RegExp('PASSE EN COURS : ' + P1 + ' sur ' + t1 + '.*réponds « passe en cours »'));
    r = tc(['prendre', t2, '--qui', 'alpha']);
    assert.strictEqual(r.code, 4, r.out + r.err); assert.match(r.err, /passe en cours : alpha a déjà 1 passe\(s\) vivante\(s\) \(P-\d{6} sur /);
    assert.deepStrictEqual(empreinte(), avant2, 'refus = rien d\'écrit (export, historique, passes, tâches)');
    assert.strictEqual(T.voir(t2).tache.etat, 'envoyee');
    assert.strictEqual(avant.historique, empreinte().historique - 2, 'a écrit : l\'ajout de la tâche suivante et la tâche réservée à Bravo par le réveil (T-000630)');
    r = tc(['passe', '--qui', 'alpha']); assert.strictEqual(r.code, 0, r.err); assert.match(r.out, new RegExp('^' + P1 + ' alpha ' + t1 + ' .*vivante'));
    r = tc(['passe', '--qui', 'india']); assert.strictEqual(r.code, 4); assert.match(r.out, /aucune passe vivante pour india/);
    r = tc(['mes', '--qui', 'india'], { GROK_TACHES_DB: '' }); assert.ok(!/PASSE EN COURS/.test(r.out), 'pas de bandeau sans passe');
  } finally { srv.close(); }
  for (const b of ['alpha', 'bravo']) fs.rmSync(path.join(WH, b + '.json'), { force: true }); // le serveur est fermé : plus de faux webhook
  cas('un envoi de l\'horloge pendant une passe vivante répond « passe en cours » : rien envoyé, rien écrit ; bandeau PASSE EN COURS ; prendre refusé');
  for (const p of (T.passesVivantes().bravo || [])) T.changer(p.tache, 'liberer', 'bravo', 'essai'); // la tâche réservée à Bravo par le réveil (T-000630) est rendue

  // ---------- Parallèle par bot ----------
  const t3 = nouvelle('alpha', 'Troisième');
  code(() => T.changer(t3, 'prendre', 'alpha'), 4, /maximum 1/);
  code(() => T.parallele('alpha', 2, 'alpha'), 4, /seul Steve/);
  code(() => T.parallele('alpha', 99, 'steve'), 2);
  assert.deepStrictEqual(T.parallele('alpha'), { bot: 'alpha', n: 1, defaut: true });
  assert.deepStrictEqual(T.parallele('alpha', 2, 'steve'), { bot: 'alpha', n: 2, defaut: false });
  const P3 = T.changer(t3, 'prendre', 'alpha').passe.id;
  code(() => T.changer(nouvelle('alpha', 'Quatrième'), 'prendre', 'alpha'), 4, /maximum 2/);
  T.changer(t3, 'bloquer', 'alpha', 'attend une clé');
  assert.strictEqual(passesDe(t3).find(p => p.id === P3).motif, 'bloquer');
  T.changer(t3, 'finir', 'alpha'); // (une tâche bloquée mettrait Alpha « en attente » plus bas)
  T.parallele('alpha', 1, 'steve');
  let r = tc(['parallele', 'alpha']); assert.match(r.out, /alpha : 1 passe\(s\) en parallèle/);
  cas('parallèle : 1 par défaut, réglable par Steve seulement ; bloquer ferme la passe');

  // ---------- Preuve 3 : bail échu ----------
  db().prepare("UPDATE passes SET bail = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(P1); // le temps passe (la passe n'a plus donné signe de vie)
  r = ry(['alpha', P1]); assert.strictEqual(r.code, 3); assert.match(r.out, /morte \(bail échu/);
  assert.ok(!(T.passesVivantes().alpha || []).length, 'bail échu : plus vivante, même avant le ramassage');
  const presence = { contacts: {}, passes: T.passesVivantes(), cli: [], grokbot: true };
  assert.strictEqual(SB.deriver(T.liste({ etat: 'tout' }), [], presence).alpha.statut, 'repos', 'sans passe vivante : pas au travail, même avant le ramassage');
  r = tc(['passes', '--toutes']); assert.strictEqual(r.code, 0, r.err);   // n'importe quel passage du noyau ramasse
  assert.match(r.out, new RegExp(P1 + ' alpha ' + t1 + ' .*morte \\(bail-expire'));
  const v1 = T.voir(t1);
  assert.strictEqual(v1.tache.etat, 'envoyee', 'la tâche est libérée');
  assert.deepStrictEqual((({ qui, action, de_etat, a_etat }) => [qui, action, de_etat, a_etat])(v1.historique.slice(-1)[0]), ['alpha', 'bail-expire', 'en-cours', 'envoyee']);
  assert.ok(JSON.parse(fs.readFileSync(EXPORT, 'utf8')).taches.find(x => x.id === t1).etat === 'envoyee', 'export refait');
  r = tc(['bail', P1, '--qui', 'alpha']); assert.strictEqual(r.code, 4); assert.match(r.err, /morte \(bail-expire/);
  r = tc(['prendre', t1, '--qui', 'alpha']); assert.strictEqual(r.code, 0, r.err);   // reprise propre : nouvelle passe
  const P1b = idPasse(r.out); assert.notStrictEqual(P1b, P1);
  assert.strictEqual(SB.deriver(T.liste({ etat: 'tout' }), [], Object.assign({}, presence, { passes: T.passesVivantes() })).alpha.statut, 'travaille');
  cas('un bail échu rend la passe morte : verifier refuse, le bot quitte le travail, la tâche revient à envoyee (historique, export), on la reprend proprement');

  // ---------- Renouveler le bail ----------
  const avantBail = db().prepare('SELECT bail FROM passes WHERE id = ?').get(P1b).bail;
  r = tc(['bail', P1b, '--qui', 'bravo']); assert.strictEqual(r.code, 4); assert.match(r.err, /est à alpha/);
  r = tc(['bail', P1b, '--qui', 'alpha', '--minutes', '0']); assert.strictEqual(r.code, 2);
  r = tc(['bail', t1, '--qui', 'alpha', '--minutes', '600']); assert.strictEqual(r.code, 0, r.err); // par l'id de la tâche aussi
  const apres = db().prepare('SELECT bail FROM passes WHERE id = ?').get(P1b).bail;
  assert.ok(apres > avantBail && Date.parse(apres) - Date.now() > 590 * 60000, avantBail + ' -> ' + apres);
  T.changer(t1, 'liberer', 'alpha');
  assert.strictEqual(passesDe(t1).slice(-1)[0].motif, 'liberer');
  r = ry(['alpha', P1b]); assert.strictEqual(r.code, 3); assert.match(r.out, /fermée \(liberer/);
  cas('bail : renouvelé par son bot (par passe ou par tâche), refusé à un autre ; liberer ferme la passe');

  // ---------- Assigner, fusionner, Steve ferment aussi ----------
  const t5 = nouvelle('alpha', 'Redonnée'); T.changer(t5, 'prendre', 'alpha');
  T.assigner(t5, { role: roleDe('bravo') }, 'steve');
  assert.strictEqual(passesDe(t5).slice(-1)[0].motif, 'assigner');
  T.changer(t5, 'prendre', 'bravo'); T.changer(t5, 'finir', 'bravo'); T.changer(t5, 'rouvrir', 'steve', 'encore');
  assert.ok(passesDe(t5).every(p => p.fin), 'aucune passe ouverte après finir / rouvrir');
  cas('assigner ferme la passe de l\'ancien bot ; finir puis rouvrir : rien d\'ouvert');

  if (!MUTANT && process.platform === 'win32') {
    // ---------- Lanceurs : -Passe obligatoire (code 3), faux claude / grok ----------
    const BIN = path.join(DIR, 'bin'); fs.mkdirSync(BIN);
    fs.writeFileSync(path.join(BIN, 'claude.cmd'), '@echo off\r\necho faux claude> "%~dp0claude-lance.txt"\r\nexit /b 0\r\n');
    fs.writeFileSync(path.join(BIN, 'grok.cmd'), '@echo off\r\necho faux grok> "%~dp0grok-lance.txt"\r\nexit /b 0\r\n');
    const envPs = Object.assign({}, ENV);
    const kPath = Object.keys(envPs).find(k => k.toUpperCase() === 'PATH') || 'PATH';
    envPs[kPath] = BIN + ';' + (envPs[kPath] || '');
    const ps = (fichier, args) => res(spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fichier, ...args], { encoding: 'utf8', env: envPs, timeout: 120000 }));
    // Copie d'un lancer-une.ps1 dans un faux arbre (…\Tools\Audio\essai) ; son genie.js renvoie au vrai (même base d'essai)
    const OUT = path.join(DIR, 'arbre', 'Workshop','Core'), ESSAI = path.join(DIR,'arbre','Tools','Audio','essai');
    fs.mkdirSync(ESSAI, { recursive: true }); fs.mkdirSync(OUT,{recursive:true});
    fs.copyFileSync(path.join(ICI, '..', '..', 'Tools', 'Audio', 'Jukebox', 'lancer-une.ps1'), path.join(ESSAI, 'lancer-une.ps1'));
    for (const module of ['genie.js','chemins.js','projets.js']) fs.writeFileSync(path.join(OUT, module), "const r = require('child_process').spawnSync(process.execPath, [" + JSON.stringify(path.join(ICI, module)) + ", ...process.argv.slice(2)], { stdio: 'inherit' }); process.exitCode = r.status === null ? 1 : r.status;\n");
    const lireTexte = f => { const b = fs.readFileSync(f); return b[0] === 0xFF && b[1] === 0xFE ? b.toString('utf16le').replace(/^\uFEFF/, '') : b.toString('utf8'); }; // Out-File de Windows PowerShell 5 écrit en UTF-16
    const fin = () => fs.existsSync(path.join(ESSAI, 'passes-fin.txt')) ? lireTexte(path.join(ESSAI, 'passes-fin.txt')) : '';
    const LANCE = path.join(BIN, 'claude-lance.txt');
    r = ps(path.join(ESSAI, 'lancer-une.ps1'), ['-P', 'SANS']);
    assert.strictEqual(r.code, 3, r.out + r.err); assert.match(fin(), /fin SANS .* code=3 refus-passe/); assert.ok(!fs.existsSync(LANCE), 'aucun claude lancé');
    r = ps(path.join(ESSAI, 'lancer-une.ps1'), ['-P', 'MORTE', '-Passe', P1]);
    assert.strictEqual(r.code, 3, r.out + r.err); assert.match(fin(), /fin MORTE .* code=3 refus-genie/); assert.ok(!fs.existsSync(LANCE), 'aucun claude lancé');
    const t6 = nouvelle('alpha', 'Lancée'); T.fermer();
    const P6 = idPasse(tc(['prendre', t6, '--qui', 'alpha', '--outil', 'essai']).out);
    fs.writeFileSync(path.join(ESSAI, 'brief-VIVE.txt'), 'essai');
    r = ps(path.join(ESSAI, 'lancer-une.ps1'), ['-P', 'VIVE', '-Passe', P6]);
    assert.strictEqual(r.code, 0, r.out + r.err); assert.ok(fs.existsSync(LANCE), 'passe vivante : le (faux) claude part'); assert.match(fin(), /fin VIVE .* code=0/);
    // lancer-grok.ps1 (le vrai fichier ; il se place à la racine du repo, rien n'y est écrit) : sorties dans DIR
    const LG = path.join(ICI, 'lancer-grok.ps1'), S = path.join(DIR, 'grok-essai'), BR = path.join(DIR, 'brief-grok.txt');
    fs.writeFileSync(BR, 'essai');
    r = ps(LG, ['-Brief', BR, '-Sortie', S]);
    assert.strictEqual(r.code, 3, r.out + r.err); assert.match(fs.readFileSync(S + '.fin', 'utf8'), /^exit=3 refus-passe/);
    r = ps(LG, ['-Brief', BR, '-Sortie', S, '-Passe', P1]);
    assert.strictEqual(r.code, 3, r.out + r.err); assert.match(fs.readFileSync(S + '.fin', 'utf8'), /^exit=3 refus-genie/);
    assert.ok(!fs.existsSync(path.join(BIN, 'grok-lance.txt')), 'aucun grok lancé');
    r = ps(LG, ['-Brief', BR, '-Sortie', S, '-Passe', P6, '-Qui', 'alpha']);
    assert.strictEqual(r.code, 0, r.out + r.err); assert.ok(fs.existsSync(path.join(BIN, 'grok-lance.txt')), 'passe vivante : le (faux) grok part');
    assert.match(fs.readFileSync(S + '.fin', 'utf8'), /^exit=0 /);
    cas('lanceurs : sans -Passe ou passe morte = code 3 (refus-passe / refus-genie), rien lancé ; passe vivante = la passe part');

    // TriCatalogue n'a plus de lanceur de passes (retiré au déménagement du 7 déc. 2026) : le lanceur d'outil est vérifié plus haut (copie de Jukebox).
  }

  if (!MUTANT) {
    // ---------- Mutation : sans la garde « passe en cours », la preuve 1 échoue ----------
    const M = path.join(DIR, 'mutant', 'noyau'); fs.mkdirSync(M, { recursive: true });
    for (const f of fs.readdirSync(ICI)) if (/\.(js|json)$/.test(f) && fs.statSync(path.join(ICI, f)).isFile()) fs.copyFileSync(path.join(ICI, f), path.join(M, f));
    const src = fs.readFileSync(path.join(M, 'taches.js'), 'utf8');
    const garde = "if (vive) throw refus('passe en cours : '";
    assert.strictEqual(src.split(garde).length, 2, 'la garde « passe en cours » doit exister une seule fois dans taches.js');
    fs.writeFileSync(path.join(M, 'taches.js'), src.replace(garde, "if (false) throw refus('passe en cours : '"));
    // La copie vit sous %TEMP% : son __dirname ne voit plus la semence des projets. Semence d'ESSAI écrite par le test (jamais celle de l'installation).
    const SEMENCE_ESSAI = path.join(DIR, 'projets-essai.json');
    fs.writeFileSync(SEMENCE_ESSAI, JSON.stringify({ format: 1, projets: [{ cle: 'grok-engine', nom: 'Moteur', dossier: '.' }] }));
    const m = res(spawnSync(process.execPath, [path.join(M, 'test-passes.js')], { encoding: 'utf8', env: Object.assign({}, process.env, { PASSES_MUTANT: '1', GROK_PROJETS: SEMENCE_ESSAI }), timeout: 300000 }));
    assert.notStrictEqual(m.code, 0, 'le mutant aurait dû échouer :\n' + m.out + m.err);
    assert.match(m.out + m.err, /second réveil|second reprendre/, 'le mutant doit tomber sur la preuve des réveils simultanés :\n' + m.out + m.err);
    console.log('       mutation (garde retirée, copie dans %TEMP%) : test-passes échoue -> ' + ((m.out + m.err).match(/(second réveil|second reprendre)[^\n]*/) || [''])[0].slice(0, 160));
    cas('mutation : retirer le refus « passe en cours » fait échouer ce test');
  }

  T.fermer();
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch (e) { /* Windows : base encore ouverte */ }
  console.log('test-passes : OK (' + nCas + ' cas)' + (MUTANT ? ' [MUTANT]' : ''));
})().catch(e => { console.error(e); try { T.fermer(); } catch (x) { /* rien */ } process.exitCode = 1; });
