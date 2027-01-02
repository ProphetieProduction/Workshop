
'use strict';
require('../Core/temp-studio-redir.js'); // T-000879 : temporaire du studio (Tools/Workshop/Workspace/Temp)
// T-000874 : preuve isolee. La garde transmet son mutex dedie, le precontrole vise le candidat
// du depot WORKSHOP_DEPOT meme quand A sert depuis son instantane, un candidat casse est
// rejete sans quitter A, puis C est accepte. Jamais 48000, jamais Local\WorkshopGardeAccueil,
// jamais la base de production.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const { execFileSync, spawn } = require('node:child_process');

const source = require('../Core/installation').root;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-t874-'));
const depot = path.join(tmp, 'depot');
const donnees = path.join(tmp, 'donnees');
const etat = path.join(tmp, 'etat', 'releve.json');
const journaux = path.join(tmp, 'journaux');
const base = path.join(donnees, 'taches.db');
const STABLE_MS = 180000;
const TACHE = 'T-000001';

const dodo = ms => new Promise(r => setTimeout(r, ms));
const git = (...a) => execFileSync('git', a, { cwd: depot, windowsHide: true, encoding: 'utf8' }).trim();
let echecs = 0, total = 0;
function verifier(c, nom, detail) {
  total++;
  if (!c) echecs++;
  console.log((c ? 'PASSE ' : 'ECHEC ') + nom + (detail ? ' | ' + detail : ''));
}
function info(t) { console.log('INFO  ' + t); }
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
function vivant(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }
function production() {
  const pids = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "@(Get-NetTCPConnection -LocalPort 48000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique) -join ','"],
    { windowsHide: true, encoding: 'utf8' }).trim();
  const gardes = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "@(Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -match 'garde-accueil' -and $_.CommandLine -notlike '*\\Temp\\*' } | ForEach-Object { $_.ProcessId }) -join ','"],
    { windowsHide: true, encoding: 'utf8' }).trim();
  return { head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, windowsHide: true, encoding: 'utf8' }).trim(), port48000: pids, gardes };
}
function cli(args, env) { return execFileSync(process.execPath, args, { cwd: depot, env, windowsHide: true, encoding: 'utf8' }).trim(); }

async function gardeMutex(env) {
  const dep = require(path.join(source, 'Tools/Workshop/Interface/deploiement.js'));
  const avant = { ...process.env };
  for (const k of Object.keys(process.env)) delete process.env[k];
  Object.assign(process.env, avant, env);
  try { return await dep.guarded(); }
  finally {
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, avant);
  }
}

(async () => {
  let garde = null;
  const avantProd = production();
  info('production avant : ' + JSON.stringify(avantProd));
  info('dossier ' + tmp);
  try {
    const gardeSrc = fs.readFileSync(path.join(source, 'Tools/Workshop/Interface/garde-accueil.ps1'), 'utf8');
    verifier(/\$nomMutexGarde = \[string\]\$Mutex/.test(gardeSrc) && /\$env:WORKSHOP_GARDE_MUTEX = \$nomMutexGarde/.test(gardeSrc) && /\$mutexGarde = New-Object/.test(gardeSrc) && !/\$mutex = New-Object/.test(gardeSrc),
      'la garde garde le nom du mutex avant de creer l objet, et le publie par environnement');

    execFileSync('git', ['clone', '-q', '--local', '--no-hardlinks', source, depot], { windowsHide: true });
    fs.mkdirSync(path.join(depot, 'Catalog'), { recursive: true });
    fs.mkdirSync(donnees, { recursive: true });
    for (const f of ['deploiement.js', 'garde-accueil.ps1']) {
      fs.copyFileSync(path.join(source, 'Tools/Workshop/Interface', f), path.join(depot, 'Tools/Workshop/Interface', f));
    }
    git('config', 'user.name', 'essai-t874'); git('config', 'user.email', 'essai@example.invalid');
    git('add', 'Tools/Workshop/Interface/deploiement.js', 'Tools/Workshop/Interface/garde-accueil.ps1');
    git('commit', '--allow-empty', '-qm', 'T-000874 correctifs de garde isolee et de precontrole du candidat');
    const A = git('rev-parse', 'HEAD');
    info('A = ' + A);

    const port = await portLibre();
    if (port === 48000) throw Error('port dedie invalide');
    const mutex = 'Local\\WorkshopGardeEssaiT874-' + process.pid;
    info('port ' + port + ' mutex ' + mutex);

    const env = { ...process.env, WORKSHOP_DEPOT: depot, WORKSHOP_RELEVE_ETAT: etat, WORKSHOP_RELEVE_STABLE_MS: String(STABLE_MS),
      GROK_DONNEES: donnees, GROK_TACHES_DB: base, GROK_TACHES_EXPORT: path.join(donnees, 'export.json'), GROK_TACHES_SANS_MD: '1',
      GROK_WEBHOOKS: path.join(donnees, 'aucun-webhook'), ACCUEIL_WEBHOOK: path.join(donnees, 'aucun-webhook.json'),
      WORKSHOP_HORLOGE: '0', WORKSHOP_LOCAL_ONLY: '1', GROKBOT_STATUS: 'aucun', GROK_REGLAGE_OBSERVATEUR: '{}' };
    delete env.ACCUEIL_ESSAI; delete env.WORKSHOP_PORT; delete env.WORKSHOP_GARDE_MUTEX;

    cli(['Tools/Workshop/Core/taches.js', 'ajouter', 'T-000874 deploiement essai', '--projet', 'grok-engine', '--de', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/taches.js', 'prendre', TACHE, '--qui', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/genie.js', 'finir', TACHE, 'essai', '--qui', 'proprietaire'], env);
    cli(['Tools/Workshop/Core/taches.js', 'valider', TACHE, '--qui', 'proprietaire'], env);

    // Mutex : nom transmis, echec ferme en isolation, production inchangee hors isolation.
    const tenu = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "$c=$false; $m=New-Object System.Threading.Mutex($true, '" + mutex.replace(/'/g, "''") + "', [ref]$c); Start-Sleep -Seconds 40; $m.Dispose()"],
      { windowsHide: true, stdio: 'ignore' });
    await dodo(800);
    const okDedie = await gardeMutex({ WORKSHOP_RELEVE_ISOLE: '1', WORKSHOP_PORT: String(port), WORKSHOP_GARDE_MUTEX: mutex });
    const absent = await gardeMutex({ WORKSHOP_RELEVE_ISOLE: '1', WORKSHOP_PORT: String(port), WORKSHOP_GARDE_MUTEX: '' });
    delete process.env.WORKSHOP_GARDE_MUTEX;
    const absent2 = await gardeMutex({ WORKSHOP_RELEVE_ISOLE: '1', WORKSHOP_PORT: String(port) });
    const prodEnIso = await gardeMutex({ WORKSHOP_RELEVE_ISOLE: '1', WORKSHOP_PORT: String(port), WORKSHOP_GARDE_MUTEX: 'Local\\WorkshopGardeAccueil' });
    const prodDefaut = await gardeMutex({ WORKSHOP_PORT: '48000' });
    verifier(okDedie === true, 'guarded voit le mutex dedie transmis par environnement', String(okDedie));
    verifier(absent === false && absent2 === false, 'isolation sans nom de mutex : echec ferme', JSON.stringify({ absent, absent2 }));
    verifier(prodEnIso === false, 'isolation avec le nom du mutex de production : echec ferme', String(prodEnIso));
    verifier(prodDefaut === true, 'hors isolation, la garde de production existante reste reconnue', String(prodDefaut));
    try { execFileSync('taskkill', ['/PID', String(tenu.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}

    garde = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(depot, 'Tools/Workshop/Interface/garde-accueil.ps1'),
      '-Port', String(port), '-Intervalle', '3', '-Mutex', mutex, '-Etat', etat, '-DossierJournal', journaux, '-Depot', depot],
      { cwd: tmp, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    info('garde isolee pid ' + garde.pid);
    const sA = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === A ? s : null; }, 90000);
    verifier(!!sA, 'A fonctionne', sA ? 'pid ' + sA.pid : 'A absent');
    if (!sA) throw Error('A ne demarre pas');
    const pidA = sA.pid;

    const serveurJs = path.join(depot, 'Tools/Workshop/Interface/serveur.js');
    const marqueur = path.join(depot, 'Tools/Workshop/Interface/panne-b-t874.declencheur');
    fs.appendFileSync(serveurJs, "\n// T-000874 version B\nif (process.env.ACCUEIL_ESSAI !== '1') { setInterval(() => { if (require('fs').existsSync(" + JSON.stringify(marqueur) + ")) process.exit(3); }, 400).unref(); }\n");
    git('add', 'Tools/Workshop/Interface/serveur.js'); git('commit', '-qm', TACHE + ' version B');
    const B = git('rev-parse', 'HEAD');
    info('B = ' + B);
    const sB = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === B ? s : null; }, 180000);
    verifier(!!sB, 'B prend le relais', sB ? 'pid ' + sB.pid : 'etat ' + JSON.stringify(lireEtat()) + ' sante ' + JSON.stringify(await sante(port)));
    if (!sB) throw Error('pas de releve vers B');

    const fichierTemoin = path.join(depot, 'travail-non-commite-t874.txt');
    fs.writeFileSync(fichierTemoin, 'travail non commite T-000874\n');
    const hashTemoin = require('node:crypto').createHash('sha256').update(fs.readFileSync(fichierTemoin)).digest('hex');

    fs.writeFileSync(marqueur, 'panne B\n');
    const sR = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === A ? s : null; }, 120000);
    let e = lireEtat();
    verifier(!!sR, 'A revient seul apres la panne de B', sR ? 'pid ' + sR.pid + ' etat ' + JSON.stringify(e) : 'sante ' + JSON.stringify(await sante(port)) + ' etat ' + JSON.stringify(e));
    if (!sR) throw Error('A non revenu');
    const pidR = sR.pid;
    const snap = path.join(depot, 'Databases', 'Workshop', 'versions', A, 'Tools', 'Workshop', 'Interface', 'deploiement.js');
    verifier(fs.existsSync(snap), 'A sert depuis son instantane', snap);
    verifier(fs.existsSync(fichierTemoin) && require('node:crypto').createHash('sha256').update(fs.readFileSync(fichierTemoin)).digest('hex') === hashTemoin, 'fichier non commite conserve au retour de A');

    // Le processus revenu charge le deploiement de l instantane. Son probe par defaut doit viser le depot.
    const probeInfo = execFileSync(process.execPath, ['-e',
      "process.env.WORKSHOP_DEPOT=" + JSON.stringify(depot) + "; const d=require(" + JSON.stringify(snap) + "); console.log(d.serveurCandidat());"],
      { windowsHide: true, encoding: 'utf8', env: { ...process.env, WORKSHOP_DEPOT: depot } }).trim();
    const candidatDepot = path.join(depot, 'Tools', 'Workshop', 'Interface', 'serveur.js');
    verifier(path.resolve(probeInfo) === path.resolve(candidatDepot), 'probe par defaut vise le candidat du depot, pas l instantane A', probeInfo);

    // Candidat casse : le precontrole doit le rejeter sans quitter A.
    fs.rmSync(marqueur, { force: true });
    fs.appendFileSync(serveurJs, "\nthrow new Error('T-000874 candidat casse');\n");
    git('add', 'Tools/Workshop/Interface/serveur.js'); git('commit', '-qm', TACHE + ' candidat casse');
    const casse = git('rev-parse', 'HEAD');
    info('candidat casse = ' + casse);
    const debutCasse = Date.now();
    let quittee = false;
    let vuDiffere = false;
    while (Date.now() - debutCasse < 100000) {
      const s = await sante(port);
      if (!s || s.revision !== A || s.pid !== pidR) quittee = true;
      const log = fs.existsSync(path.join(journaux, 'serveur-accueil.log')) ? fs.readFileSync(path.join(journaux, 'serveur-accueil.log'), 'utf8') : '';
      if (log.includes('deployment deferred') || log.includes('candidat casse')) vuDiffere = true;
      e = lireEtat();
      if (e && e.essai === casse) quittee = true;
      await dodo(2000);
    }
    const sApresCasse = await sante(port);
    e = lireEtat();
    verifier(!quittee && sApresCasse && sApresCasse.revision === A && sApresCasse.pid === pidR,
      'le precontrole rejette le candidat casse sans quitter A',
      'sante ' + JSON.stringify(sApresCasse && { rev: sApresCasse.revision, pid: sApresCasse.pid }) + ' pid A ' + pidR + ' etat ' + JSON.stringify(e) + ' differe vu ' + vuDiffere);
    verifier(vuDiffere, 'le precontrole du candidat casse est differe', fs.readFileSync(path.join(journaux, 'serveur-accueil.log'), 'utf8').split(/\r?\n/).filter(l => /deploy|casse|deferred/i.test(l)).slice(-8).join(' || '));

    // C corrigee, distincte de B refusee et du candidat casse.
    fs.writeFileSync(serveurJs, fs.readFileSync(serveurJs, 'utf8').replace("\nthrow new Error('T-000874 candidat casse');\n", "\n// T-000874 version C corrigee\n"));
    git('add', 'Tools/Workshop/Interface/serveur.js'); git('commit', '-qm', TACHE + ' version C corrigee');
    const C = git('rev-parse', 'HEAD');
    info('C = ' + C);
    const sC = await attendre(async () => { const s = await sante(port); return s && s.ok && s.revision === C ? s : null; }, 420000);
    e = lireEtat();
    verifier(!!sC, 'C corrigee est acceptee et mise en service', sC ? 'pid ' + sC.pid + ' etat ' + JSON.stringify(e) : 'sante ' + JSON.stringify(await sante(port)) + ' etat ' + JSON.stringify(e));
    verifier(fs.existsSync(fichierTemoin) && require('node:crypto').createHash('sha256').update(fs.readFileSync(fichierTemoin)).digest('hex') === hashTemoin, 'fichier non commite conserve sous C');
    verifier(git('rev-parse', 'HEAD') === C, 'HEAD reste C, sans reset ni checkout');
  } catch (err) {
    echecs++;
    console.log('ECHEC exception : ' + (err && err.stack || err));
  } finally {
    if (garde) { try { execFileSync('taskkill', ['/PID', String(garde.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {} }
    await dodo(800);
    const apresProd = production();
    info('production apres : ' + JSON.stringify(apresProd));
    verifier(avantProd.port48000 === apresProd.port48000 && avantProd.gardes === apresProd.gardes,
      'production inchangee : port 48000 (pid) et garde de production identiques ; HEAD note seulement, d autres taches peuvent committer pendant l essai', JSON.stringify({ avantProd, apresProd }));
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { console.log('nettoyage incomplet ' + tmp); }
  }
  console.log((echecs ? 'ECHECS ' + echecs + ' / ' : 'OK ') + total + ' verifications');
  process.exitCode = echecs ? 1 : 0;
})();

