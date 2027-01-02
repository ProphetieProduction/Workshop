'use strict';
require('../Core/temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
// T-000873 : essai independant, hors production, du retour automatique du Workshop a la derniere
// version saine quand la version en essai tombe APRES la releve (mandat T-000871, code de T-000872).
// Copie isolee (git clone --local), vrai garde-accueil.ps1, vrais processus serveur, Git, SQLite, HTTP
// sur 127.0.0.1 et un port dedie. Jamais 48000, jamais Local\WorkshopGardeAccueil, jamais la base,
// les cles ni les webhooks de production. La panne de B est une vraie sortie du processus serveur.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');

const source = require('../Core/installation').root;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-retour-t873-'));
const depot = path.join(tmp, 'depot');
const donnees = path.join(tmp, 'donnees');
const etat = path.join(tmp, 'etat', 'releve.json');
const journaux = path.join(tmp, 'journaux');
const base = path.join(donnees, 'taches.db');
const STABLE_MS = 240000; // B reste en essai pendant les ecritures temoins et l'observation
const TACHE_DEPLOIEMENT = 'T-000001';

const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const maintenant = () => new Date().toISOString();
const dodo = ms => new Promise(r => setTimeout(r, ms));
const git = (...a) => execFileSync('git', a, { cwd: depot, windowsHide: true, encoding: 'utf8' }).trim();
const gitSource = (...a) => execFileSync('git', a, { cwd: source, windowsHide: true, encoding: 'utf8' }).trim();
function ps(cmd) { return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, encoding: 'utf8' }).trim(); }

let echecs = 0, total = 0;
function verifier(c, etape, nom, detail) {
  total++;
  if (!c) echecs++;
  console.log((c ? 'PASSE ' : 'ECHEC ') + etape + ' : ' + nom + (detail ? ' | ' + detail : ''));
}
function info(texte) { console.log('INFO  ' + texte); }
const delais = {};
function chrono(nom) { delais[nom] = Date.now(); }
function duree(nom) { return ((Date.now() - delais[nom]) / 1000).toFixed(1) + ' s'; }

function portLibre() { return new Promise((res, rej) => { const s = net.createServer(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); }); }
function sante(port) {
  return new Promise(res => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/sante', timeout: 4000 }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); });
    req.on('timeout', () => { req.destroy(); res(null); });
    req.on('error', () => res(null));
  });
}
async function attendre(pred, ms, pas = 500) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { const v = await pred(); if (v) return v; await dodo(pas); }
  return null;
}
function lireEtat() { try { return JSON.parse(fs.readFileSync(etat, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } }
function proprietaire(port) {
  const out = ps('@(Get-NetTCPConnection -LocalPort ' + port + ' -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique) -join ","');
  return out ? out.split(',').map(Number) : [];
}
function processus(pid) {
  const out = ps('$p = Get-CimInstance Win32_Process -Filter "ProcessId=' + pid + '" -ErrorAction SilentlyContinue; if ($p) { "$($p.ProcessId)|$($p.ParentProcessId)|$($p.Name)|$($p.CommandLine)" }');
  if (!out) return null;
  const [id, parent, nom, ...cmd] = out.split('|');
  return { pid: Number(id), parent: Number(parent), nom, cmd: cmd.join('|') };
}
function arbre(pid) {
  const l = [];
  let p = processus(pid);
  for (let i = 0; p && i < 8; i++) { l.push(p); p = processus(p.parent); }
  return l;
}
function dansCopie(pid) { return arbre(pid).some(p => (p.cmd || '').toLowerCase().includes(tmp.toLowerCase())); }
function cli(args, env) { return execFileSync(process.execPath, args, { cwd: depot, env, windowsHide: true, encoding: 'utf8' }).trim(); }
function sqlite(sql, ...params) {
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(base, { readOnly: true });
  try { return d.prepare(sql).all(...params); } finally { d.close(); }
}
function expurger(txt) {
  return txt.replace(/https?:\/\/[^\s"']+/g, '[url retiree]').replace(/(key|token|secret|cle|authorization)(["'\s:=]+)[^\s"']+/gi, '$1$2[retire]');
}
function lire(f) { return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : ''; }
const journalGarde = () => lire(path.join(journaux, 'garde-accueil.log'));
const journalReleve = () => lire(etat + '.log');
const journalServeur = () => lire(path.join(journaux, 'serveur-accueil.log'));

function production() {
  const db = path.join(source, 'Databases', 'Taches', 'taches.db');
  return {
    head: gitSource('rev-parse', 'HEAD'),
    port48000: proprietaire(48000).join(','),
    base: fs.existsSync(db) ? fs.statSync(db).size + ' o, modifiee ' + fs.statSync(db).mtime.toISOString() : 'absente',
    gardes: ps(`@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match [regex]::Escape('${path.join(__dirname, 'garde-accueil').replace(/'/g, "''")}') -and $_.CommandLine -match '-File' -and $_.Name -eq 'powershell.exe' -and $_.CommandLine -notmatch 'Get-CimInstance' } | ForEach-Object { [string]$_.ProcessId + '@' + $_.CreationDate.ToString('o') }) -join ','`),
  };
}

(async () => {
  let garde = null;
  const avantProd = production();
  info('dossier temporaire ' + tmp);
  info('production avant : ' + JSON.stringify(avantProd));
  try {
    execFileSync('git', ['clone', '-q', '--local', '--no-hardlinks', source, depot], { windowsHide: true });
    fs.mkdirSync(path.join(depot, 'Catalog'), { recursive: true });
    fs.mkdirSync(donnees, { recursive: true });
    git('config', 'user.name', 'essai-t873'); git('config', 'user.email', 'essai@example.invalid');
    const A = git('rev-parse', 'HEAD');
    const port = await portLibre();
    if (port === 48000) throw Error('port dedie invalide');
    const mutex = 'Local\\WorkshopGardeEssaiT873-' + process.pid;
    info('revisions : A = ' + A);
    info('port dedie ' + port + ', mutex dedie ' + mutex);

    const env = { ...process.env, WORKSHOP_DEPOT: depot, WORKSHOP_RELEVE_ETAT: etat, WORKSHOP_RELEVE_STABLE_MS: String(STABLE_MS),
      GROK_DONNEES: donnees, GROK_TACHES_DB: base, GROK_TACHES_EXPORT: path.join(donnees, 'export.json'), GROK_TACHES_SANS_MD: '1',
      GROK_WEBHOOKS: path.join(donnees, 'aucun-webhook'), ACCUEIL_WEBHOOK: path.join(donnees, 'aucun-webhook.json'),
      WORKSHOP_HORLOGE: '0', WORKSHOP_LOCAL_ONLY: '1', GROKBOT_STATUS: 'aucun', GROK_REGLAGE_OBSERVATEUR: '{}' };
    delete env.ACCUEIL_ESSAI; delete env.WORKSHOP_PORT;

    cli(['Tools/Workshop/Core/taches.js', 'ajouter', 'T-000873 deploiement essai', '--projet', 'grok-engine', '--de', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/taches.js', 'prendre', TACHE_DEPLOIEMENT, '--qui', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/genie.js', 'finir', TACHE_DEPLOIEMENT, 'essai', '--qui', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/taches.js', 'valider', TACHE_DEPLOIEMENT, '--qui', 'proprietaire'], env);
    const etatTache = sqlite('SELECT etat FROM taches WHERE id=?', TACHE_DEPLOIEMENT)[0];
    info('base isolee : ' + TACHE_DEPLOIEMENT + ' ' + (etatTache && etatTache.etat));

    // 1. A fonctionne
    chrono('depart');
    garde = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(depot, 'Tools/Workshop/Interface/garde-accueil.ps1'),
      '-Port', String(port), '-Intervalle', '3', '-Mutex', mutex, '-Etat', etat, '-DossierJournal', journaux, '-Depot', depot],
      { cwd: tmp, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortieGarde = '';
    garde.stdout.on('data', x => sortieGarde += x); garde.stderr.on('data', x => sortieGarde += x);
    info('garde isolee pid ' + garde.pid);
    const sA = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === A ? s : null; }, 90000);
    const pidA = sA && sA.pid;
    verifier(!!sA, '1', 'A fonctionne', sA ? 'revision ' + sA.revision.slice(0, 12) + ', pid serveur ' + pidA + ', port ' + port + ', apres ' + duree('depart') : 'pas de reponse de A');
    if (!sA) throw Error('A ne demarre pas');
    info('processus A : ' + JSON.stringify(processus(pidA)));
    verifier(dansCopie(pidA), '1', 'le serveur A appartient a la copie isolee');

    // 2. B reussit le precontrole puis prend reellement le relais
    const serveurJs = path.join(depot, 'Tools/Workshop/Interface/serveur.js');
    const marqueur = path.join(depot, 'Tools/Workshop/Interface/panne-b-t873.declencheur');
    fs.appendFileSync(serveurJs, '\n// T-000873 version B : tombe (sortie reelle, code 3) quand le declencheur existe, jamais pendant le precontrole (ACCUEIL_ESSAI=1).\n' +
      'if (process.env.ACCUEIL_ESSAI !== \'1\') { setInterval(() => { if (require(\'fs\').existsSync(' + JSON.stringify(marqueur) + ')) process.exit(3); }, 400).unref(); }\n');
    git('add', 'Tools/Workshop/Interface/serveur.js'); git('commit', '-qm', TACHE_DEPLOIEMENT + ' version B (tombe apres la releve sur declencheur)');
    const B = git('rev-parse', 'HEAD');
    info('revisions : B = ' + B);
    chrono('b');
    const sB = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === B ? s : null; }, 180000);
    let e = lireEtat();
    verifier(!!sB, '2', 'B reussit le precontrole puis prend reellement le relais', sB ? 'revision ' + sB.revision.slice(0, 12) + ', pid serveur ' + sB.pid + ' (A etait ' + pidA + '), bascule en ' + duree('b') + ', etat ' + JSON.stringify(e) : 'B n a pas pris le relais, etat ' + JSON.stringify(e) + ', sante ' + JSON.stringify(await sante(port)));
    if (!sB) throw Error('pas de releve vers B');
    const pidB = sB.pid;
    const debutB = Date.now();
    verifier(e && e.saine === A && e.essai === B && e.essaiLance === true, '2', 'etat de releve : saine A, essai B lance', JSON.stringify(e));
    verifier(pidB !== pidA && !processus(pidA), '2', 'A a cede le port : son processus est termine', 'pid A ' + pidA + ', pid B ' + pidB);

    // 3. Ecritures temoins apres la bascule
    const fichierTemoin = path.join(depot, 'travail-non-commite-t873.txt');
    fs.writeFileSync(fichierTemoin, 'travail non commite T-000873 ecrit sous B ' + maintenant() + '\n');
    const hashFichier = sha(fichierTemoin);
    cli(['Tools/Workshop/Core/taches.js', 'ajouter', 'livraison temoin T-000873', '--projet', 'grok-engine', '--de', 'proprietaire'], env);
    const tLiv = sqlite("SELECT id FROM taches WHERE titre='livraison temoin T-000873'")[0].id;
    cli(['Tools/Workshop/Core/taches.js', 'prendre', tLiv, '--qui', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/genie.js', 'finir', tLiv, 'livraison temoin faite sous B', '--qui', 'proprietaire'], env);
    const livAvant = sqlite('SELECT id,etat,note,fin FROM taches WHERE id=?', tLiv)[0];
    const histAvant = sqlite('SELECT id,action,qui,note FROM historique WHERE tache=? ORDER BY id', tLiv);
    const finsAvant = histAvant.filter(h => h.action === 'finir').length;
    const statutGit = git('status', '--porcelain', '--untracked-files=all');
    verifier(fs.existsSync(fichierTemoin) && /travail-non-commite-t873\.txt/.test(statutGit), '3', 'fichier non commite ecrit sous B', 'sha256 ' + hashFichier.slice(0, 16) + ', git status : ' + statutGit.replace(/\n/g, ' ; '));
    verifier(livAvant && livAvant.etat === 'finie' && finsAvant === 1, '3', 'livraison enregistree sous B', tLiv + ' ' + JSON.stringify(livAvant) + ', fins=' + finsAvant);
    const sB2 = await sante(port);
    verifier(sB2 && sB2.revision === B && sB2.pid === pidB, '3', 'B sert toujours pendant les ecritures', JSON.stringify(sB2 && { rev: sB2.revision, pid: sB2.pid }));

    // 4. Panne reelle de B
    const journalAvantPanne = journalGarde();
    fs.writeFileSync(marqueur, 'panne B\n');
    chrono('panne');
    const tombe = await attendre(async () => !processus(pidB), 30000, 250);
    verifier(!!tombe, '4', 'panne reelle de B : le processus serveur de B est sorti', 'pid B ' + pidB + ', sortie constatee a ' + maintenant() + ', ' + duree('panne') + ' apres le declencheur, ' + ((Date.now() - debutB) / 1000).toFixed(1) + ' s apres la bascule (stabilite ' + STABLE_MS / 1000 + ' s)');

    // 5. A revient seul
    chrono('retour');
    const sR = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === A ? s : null; }, 120000);
    e = lireEtat();
    verifier(!!sR, '5', 'A revient seul et sert la bonne version', sR ? 'revision ' + sR.revision.slice(0, 12) + ', pid ' + sR.pid + ', retour en ' + duree('retour') : 'A n est pas revenu, sante ' + JSON.stringify(await sante(port)) + ', etat ' + JSON.stringify(e));
    verifier(e && e.refusees.includes(B) && e.servir === 'saine' && e.saine === A && e.essai === null, '5', 'B notee refusee, service depuis la saine A', JSON.stringify(e));
    const pidR = sR && sR.pid;
    if (pidR) info('processus revenu : ' + JSON.stringify(arbre(pidR).map(p => p.pid + ' ' + p.nom + ' ' + p.cmd)));
    verifier(fs.existsSync(fichierTemoin) && sha(fichierTemoin) === hashFichier, '5', 'le fichier non commite est retrouve exact', fs.existsSync(fichierTemoin) ? 'sha256 ' + sha(fichierTemoin).slice(0, 16) : 'absent');
    const livApres = sqlite('SELECT id,etat,note,fin FROM taches WHERE id=?', tLiv)[0];
    const histApres = sqlite('SELECT id,action,qui,note FROM historique WHERE tache=? ORDER BY id', tLiv);
    const finsApres = histApres.filter(h => h.action === 'finir').length;
    verifier(JSON.stringify(livApres) === JSON.stringify(livAvant) && JSON.stringify(histApres) === JSON.stringify(histAvant), '5', 'la livraison est retrouvee exacte', JSON.stringify(livApres));
    verifier(finsApres === 1, '5', 'sans double distribution : une seule fin pour la livraison', 'fins=' + finsApres);
    verifier(git('rev-parse', 'HEAD') === B, '5', 'HEAD inchange (ni reset ni checkout)', git('rev-parse', 'HEAD').slice(0, 12));

    // 6. Pas de boucle au-dela du prochain cycle de la garde
    const observeMs = 100000;
    const vus = new Set();
    const pidsVus = new Set();
    const finObs = Date.now() + observeMs;
    while (Date.now() < finObs) { const s = await sante(port); vus.add(s ? String(s.revision).slice(0, 12) : 'aucune'); if (s) pidsVus.add(s.pid); await dodo(2000); }
    e = lireEtat();
    const nouveaux = journalGarde().slice(journalAvantPanne.length);
    const relancesEssai = (nouveaux.match(/mode essai/g) || []).length;
    verifier(vus.size === 1 && vus.has(A.slice(0, 12)) && pidsVus.size === 1, '6', 'observation ' + observeMs / 1000 + ' s : seule A repond, meme processus', 'revisions vues ' + [...vus].join(',') + ', pids ' + [...pidsVus].join(','));
    verifier(relancesEssai === 0 && e.essai === null && e.refusees.includes(B), '6', 'la version fautive n est pas relancee en boucle', 'lancements mode essai depuis la panne=' + relancesEssai + ', etat ' + JSON.stringify(e));
    info('journal garde depuis la panne :\n' + expurger(nouveaux));

    // 7. Mise en service de C corrigee
    fs.rmSync(marqueur, { force: true });
    fs.appendFileSync(serveurJs, '\n// T-000873 version C corrigee\n');
    git('add', 'Tools/Workshop/Interface/serveur.js'); git('commit', '-qm', TACHE_DEPLOIEMENT + ' version C corrigee');
    const C = git('rev-parse', 'HEAD');
    info('revisions : C = ' + C);
    chrono('c');
    const sC = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === C ? s : null; }, 240000);
    e = lireEtat();
    verifier(!!sC, '7', 'C corrigee est mise en service', sC ? 'revision ' + sC.revision.slice(0, 12) + ', pid ' + sC.pid + ', en ' + duree('c') + ', etat ' + JSON.stringify(e) : 'C n a pas pris le relais, sante ' + JSON.stringify(await sante(port)) + ', etat ' + JSON.stringify(e));
    if (sC) {
      const stable = await attendre(() => { const x = lireEtat(); return x && x.saine === C && !x.essai ? x : null; }, STABLE_MS + 90000, 2000);
      verifier(!!stable, '7', 'C confirmee saine apres la duree de stabilite', JSON.stringify(lireEtat()) + ', ' + duree('c'));
      const sC2 = await sante(port);
      verifier(sC2 && sC2.revision === C, '7', 'C sert toujours apres confirmation', JSON.stringify(sC2 && sC2.revision));
    }
    verifier(fs.existsSync(fichierTemoin) && sha(fichierTemoin) === hashFichier, '7', 'fichier non commite toujours exact sous C');
    const livC = sqlite('SELECT id,etat,note,fin FROM taches WHERE id=?', tLiv)[0];
    verifier(JSON.stringify(livC) === JSON.stringify(livAvant), '7', 'livraison toujours exacte sous C', JSON.stringify(livC));

    console.log('\n===== journal garde-accueil.log (expurge) =====\n' + expurger(journalGarde()));
    console.log('===== journal releve (expurge) =====\n' + expurger(journalReleve()));
    console.log('===== journal serveur-accueil.log (expurge, fin) =====\n' + expurger(journalServeur()).slice(-3000));
    if (sortieGarde.trim()) console.log('===== sortie de la garde =====\n' + expurger(sortieGarde).slice(-1500));
  } catch (err) {
    echecs++; console.log('ECHEC exception : ' + (err && err.stack || err));
  } finally {
    if (garde) { try { execFileSync('taskkill', ['/PID', String(garde.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {} }
    await dodo(800);
    const apresProd = production();
    info('production apres : ' + JSON.stringify(apresProd));
    const meme = avantProd.port48000 === apresProd.port48000 && avantProd.gardes === apresProd.gardes && avantProd.base === apresProd.base;
    verifier(meme, 'controle', 'production : port 48000 (pid), garde de production (pid et demarrage) et base identiques avant/apres ; HEAD note seulement, d autres taches peuvent committer pendant l essai', JSON.stringify({ avantProd, apresProd }));
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { console.log('nettoyage incomplet : ' + tmp); }
  }
  console.log('\n' + (echecs ? 'ECHECS ' + echecs + ' / ' : 'OK ') + total + ' verifications');
  process.exitCode = echecs ? 1 : 0;
})();
