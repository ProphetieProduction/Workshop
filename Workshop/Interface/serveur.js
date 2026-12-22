// Accueil du Workshop (passe 1) : une seule page pour tout le réseau local (PC, tablette, téléphone).
// Espaces swipeables (Workshop, Classeur, Équipe), tiroir Wishlist (lu dans la liste de tâches), lanceur et relais des outils.
// Node.js sans dépendance. Réutilise le noyau (ENGINE, envoyer, workshop.js) sans passer par creerServeur :
// le relais doit transmettre les corps POST tels quels (creerServeur les lit en JSON avant l'API).
'use strict';
const FUSEAU = process.env.WORKSHOP_TIMEZONE || require('../Core/chemins.js').reglage('fuseau', undefined) || undefined; // fuseau de la machine, ou WORKSHOP_TIMEZONE (nom IANA)
if (process.env.WORKSHOP_REVIEW_ONLY === '1') {
  require('./sources-review.js').start();
  return;
}
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const N = require('../Core/noyau.js');
const K = require('../Core/cle-wishlist.js'); // clé stable des souhaits (même formule que wishlist-md.js et importer-taches.js)
const TB = require('../Core/taches.js'); // base de tâches unique (taches.db) : tableau, bureau, tri de Steve, demandes (fondation BD, étape 4)
const V = require('../Core/validation.js'); // demandes de validation (base des tâches, table validations) : lecture seule ici, les gestes se font dans l'outil
const CL = require('../Core/classeur.js'); // règles d'équipe (classeur.db) : lecture seule ici (jamais créée ni écrite par l'Accueil)
const P = require('../Core/personnages.js'); // fiches du tiroir Personnages : lecture seule ici (écriture : noyau/personnages.js)
const ET = require('../Core/etats.js'); // états officiels : colonnes du tableau, GET /api/etats (libellés de la page)
const ER = require('./erreurs.js'); // journal des erreurs de l'application (500, exceptions) : donnees/erreurs-accueil.txt, hors git (T-000648)
const G = require('../Core/genie.js'); // Genie : la variable (cadran) et l'horloge (seul chemin d'envoi des tâches aux bots)
const SB = require('../Core/statut-bots.js'); // statut (face) de chaque bot : dérivé de taches.db seulement (une seule fonction, servie à toutes les pages)
const QO = require('./questions-observateur.js'); // questions de l'observateur : auteur « Atelier », fermeture quand les conflits cités ont disparu
const LG = require('../Core/langue/serveur.js'); // langue de l'interface (anglais par défaut, sélecteur EN / FR en haut à droite)
const VIS = require('../Core/visionneuse/visionneuse.js'); // visionneuse : tout fichier de Grok_Engine, lecture seule (/visionneuse/*, /api/visionneuse/*)
// Messages affichés par la page (erreurs, avertissements, libellés renvoyés par l'API) : langue de l'interface (noyau/langue, clés accueil.srv.*).
const CH = require('../Core/chemins.js'); // programme, données et config du Workshop : un seul endroit
const LT = (k, v) => require('../Core/langue/serveur.js').t('accueil.srv.' + k, v);

const PORT_DEFAUT = 48000; // remplace « The Workshop » (ancien Outils/Workshop, archivé le 20 nov. 2026) au même lien
// Le jeu (outil « jeu ») : le projet de la table projects qui a un port (noyau/projets.js, T-000759), déjà en réseau local : lien direct.
const JEU = (() => { try { const p = require('../Core/projets.js').avecPort()[0]; return p ? { nom: p.nom, port: p.port, projet: p.cle } : null; } catch (e) { return null; } })();
// Outils lancés à la demande. Tous écoutent 127.0.0.1 seulement : la tablette passe par le relais /outil/<id>/.
const OUTILS = {
  catalogue:     { nom: 'Catalogue',      port: 47831, dossier: path.join(CH.PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue') },
  // Crazy Threads, Voice Forge et le Jukebox sont des MODULES depuis le 26 nov. 2026 (MODULES plus bas) : plus de port ici.
};
// Déjà en réseau local, jamais démarrés par l'accueil : relayés aussi, pour s'afficher DANS l'accueil (même origine).
const EXTERNES = JEU ? { jeu: { nom: JEU.nom, port: JEU.port } } : {};
const RELAIS = Object.assign({}, OUTILS, EXTERNES); // tout ce qui passe par /outil/<id>/
// MODULES (ARCHITECTURE.md étape 3) : un outil devenu module vit DANS ce serveur : page sous /m/<id>/, API sous /m/<id>/api/<…>.
// Aucun port, aucun processus à démarrer, aucun relais. Chaque module : { id, nom, page (chemin du .html), api(req, res, sous) -> true si traitée }.
const MODULES = { fabrication: require('../../Tools/Props/module.js'), chantier: require('../Chantier/module.js'), perfectmotion: require('../../Tools/Characters/PerfectMotion/module.js'), soulforge: require('../../Tools/Characters/SoulForge/module.js'),
  voiceforge: require('../../Tools/Characters/VoiceForge/serveur.js').module(), crazythreads: require('../../Tools/Characters/CrazyThreads/serveur.js').module(), jukebox: require('../../Tools/Audio/Jukebox/serveur.js').module() };
// Classeur : trois tiroirs, lecture seule (noms, tailles, dates ; jamais le contenu).
const TIROIRS = {
  archives:   { titre: 'Archives',   dossier: path.join(N.ENGINE, 'Archives') },
  references: { titre: 'Références', dossier: path.join(N.ENGINE, 'Regles') },
  sources:    { titre: 'Sources',    dossier: path.join(N.ENGINE, 'Sources') },
};
// Assets servis sous /assets/ : WORKSHOP_ASSETS (essais) seul ; sinon les assets de l'installation (clé « assets » de workshop.json, sinon
// Database/Taches/assets, hors git : illustrations propres à l'installation), puis ceux du programme (accueil/assets, neutres). Lecture seule.
const ASSETS_PROGRAMME = path.join(__dirname, 'assets');
const DOSSIERS_ASSETS = (() => {
  if (process.env.WORKSHOP_ASSETS) return [path.resolve(process.env.WORKSHOP_ASSETS)];
  const inst = require('../Core/chemins.js').fichierReglage('assets', 'assets');
  try { if (inst && fs.statSync(inst).isDirectory()) return [inst, ASSETS_PROGRAMME]; } catch (e) { /* pas d'assets d'installation */ }
  return [ASSETS_PROGRAMME];
})();
function fichierAsset(nom) {
  for (const d of DOSSIERS_ASSETS) { const f = path.join(d, nom); try { if (fs.statSync(f).isFile()) return f; } catch (e) { /* suivant */ } }
  return path.join(DOSSIERS_ASSETS[DOSSIERS_ASSETS.length - 1], nom);
}
const FICHIER_POSTES = require('./postes-fichier.js').fichierPostes(); // disposition de l'installation (Database/Taches/postes.js) si elle existe, sinon la neutre du programme
// Fichiers de la page (liste blanche).
const STATIQUES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/accueil.css': ['accueil.css', 'text/css; charset=utf-8'],
  '/accueil.js': ['accueil.js', 'text/javascript; charset=utf-8'],
  '/postes.js': ['postes.js', 'text/javascript; charset=utf-8'],
  '/bureau.js': ['bureau.js', 'text/javascript; charset=utf-8'],
  '/scene.js': ['scene.js', 'text/javascript; charset=utf-8'],
  '/musique.js': ['musique.js', 'text/javascript; charset=utf-8'],
  '/clic-fenetre.js': ['clic-fenetre.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
};

// ---------- Sécurité : même règle que les outils en réseau (localhost ou IPv4 privée) ----------
function ipv4Privee(ip) {
  const p = String(ip || '').split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return false;
  const a = +p[0], b = +p[1];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}
function hotePrive(h) {
  const s = String(h || '');
  if (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(s)) return true;
  const m = /^([\d.]+)(?::(\d+))?$/.exec(s);
  return !!(m && ipv4Privee(m[1]));
}
function originePrivee(o) {
  if (!o) return true;
  const m = /^http:\/\/([^/]+)$/.exec(o);
  return !!(m && hotePrive(m[1]));
}
function ipLan() {
  const nets = os.networkInterfaces();
  for (const nom of Object.keys(nets)) {
    if (/virtual|vethernet|vbox|docker|wsl|hyper-v|loopback|bluetooth/i.test(nom)) continue;
    for (const inf of nets[nom] || []) if (inf.family === 'IPv4' && !inf.internal && ipv4Privee(inf.address)) return inf.address;
  }
  return '';
}

// ---------- Petits outils HTTP ----------
function entetesCache(type) {
  // html/js/css/manifest : ne pas laisser un téléphone ou une tablette garder une vieille copie du programme.
  if (/^text\/(html|css|javascript)\b|^application\/manifest\b/.test(type)) {
    return { 'Cache-Control': 'no-store, no-cache, must-revalidate', Pragma: 'no-cache', Expires: '0' };
  }
  return { 'Cache-Control': 'no-cache' };
}
function servir(res, f, type) {
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(LT('introuvable')); }
    res.writeHead(200, Object.assign({ 'Content-Type': type, 'Content-Length': st.size }, entetesCache(type)));
    fs.createReadStream(f).pipe(res);
  });
}
// Fichier avec requêtes Range (lecture audio : l'iPad exige 206 Partial Content pour un mp3).
function servirPlage(req, res, f, type) {
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(LT('introuvable')); }
    const base = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes' }, entetesCache(type));
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    if (!m || (!m[1] && !m[2])) { res.writeHead(200, Object.assign(base, { 'Content-Length': st.size })); return req.method === 'HEAD' ? res.end() : fs.createReadStream(f).pipe(res); }
    const debut = m[1] ? parseInt(m[1], 10) : Math.max(0, st.size - parseInt(m[2], 10));
    const fin = m[1] && m[2] ? Math.min(parseInt(m[2], 10), st.size - 1) : st.size - 1;
    if (debut >= st.size || debut > fin) { res.writeHead(416, { 'Content-Range': 'bytes */' + st.size }); return res.end(); }
    res.writeHead(206, Object.assign(base, { 'Content-Range': 'bytes ' + debut + '-' + fin + '/' + st.size, 'Content-Length': fin - debut + 1 }));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(f, { start: debut, end: fin }).pipe(res);
  });
}
// Tampon du programme (date des fichiers de la page) : si la tablette a encore une vieille copie, elle se recharge toute seule.
function codeDuFront() {
  const fichiers = [
    path.join(__dirname, 'index.html'),
    path.join(__dirname, 'accueil.css'),
    path.join(__dirname, 'accueil.js'),
    FICHIER_POSTES,
    path.join(__dirname, 'bureau.js'),
    path.join(__dirname, 'scene.js'),
    path.join(__dirname, 'musique.js'),
    path.join(CH.PROGRAMME, 'Core', 'public', 'workshop.js'),
    ...LG.codes().map(c => path.join(LG.DOSSIER, c + '.json')), path.join(LG.DOSSIER, 'langue.js'), // un dictionnaire changé = tablettes rechargées
  ];
  const h = crypto.createHash('sha1');
  for (const f of fichiers) {
    try { const st = fs.statSync(f); h.update(f + ':' + st.mtimeMs + ':' + st.size); } catch (e) { h.update(f + ':0'); }
  }
  return h.digest('hex').slice(0, 12);
}
// postes.js (positions et visuel) + les noms et rôles des bots lus dans la table bots de taches.db (accueil/noms-bots.js, T-000760).
function servirPostes(res, methode) {
  let src; try { src = fs.readFileSync(FICHIER_POSTES, 'utf8'); } catch (e) { res.writeHead(404); return res.end(LT('introuvable')); }
  const type = 'text/javascript; charset=utf-8', buf = Buffer.from(src + require('./noms-bots.js').script() + `
;{
  // Keep the user's layout and add the shared tool to older workspaces.
  const links = window.POSTES?.zones?.find(z => z.id === 'outils')?.liens;
  if (links && !links.some(l => l.outil === 'fabrication'))
    links.splice(links.findIndex(l => l.outil === 'catalogue') + 1, 0, { etiquette: 'Fabrication', icone: '\u{1F5A8}\uFE0F', outil: 'fabrication' });
}
`, 'utf8');
  res.writeHead(200, Object.assign({ 'Content-Type': type, 'Content-Length': buf.length }, entetesCache(type)));
  if (methode === 'HEAD') return res.end();
  res.end(buf);
}
function servirAccueil(res, methode) {
  const code = codeDuFront();
  let html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  html = html.replace(/(\/(?:accueil\.css|workshop\.js|postes\.js|bureau\.js|scene\.js|musique\.js|accueil\.js|manifest\.webmanifest))"/g, '$1?v=' + code + '"');
  html = html.replace('<script src="/workshop.js', '<script>window.WORKSHOP_CODE=' + JSON.stringify(code) + ';</script>\n<script src="/workshop.js');
  const buf = Buffer.from(html, 'utf8');
  res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': buf.length }, entetesCache('text/html; charset=utf-8')));
  if (methode === 'HEAD') return res.end();
  res.end(buf);
}
function getJson(hote, port, chemin, ms) {
  return new Promise((ok, mal) => {
    const req = http.get({ host: hote, port, path: chemin, headers: { Host: '127.0.0.1:' + port }, timeout: ms || 4000 }, r => {
      const morceaux = []; r.on('data', c => morceaux.push(c));
      r.on('end', () => { try { ok({ code: r.statusCode, corps: JSON.parse(Buffer.concat(morceaux).toString('utf8') || '{}') }); } catch (e) { mal(new Error(LT('illisible'))); } });
    });
    req.on('timeout', () => req.destroy(new Error(LT('delai'))));
    req.on('error', mal);
  });
}
// Répond-il en HTTP (n'importe quel code < 500) ? Pour le jeu, qui n'a pas de /api/ping.
const repond = (port) => new Promise(ok => {
  const q = http.get({ host: '127.0.0.1', port, path: '/', timeout: 1500 }, r => { r.resume(); ok(r.statusCode < 500); });
  q.on('timeout', () => q.destroy()); q.on('error', () => ok(false));
});
const ping = (port) => getJson('127.0.0.1', port, '/api/ping', 1500).then(r => r.code === 200, () => false);
const dodo = ms => new Promise(r => setTimeout(r, ms));

// ---------- Lanceur : même logique que les Lancer.bat (ping, sinon node serveur.js détaché, attendre 15 s) ----------
const enDemarrage = {};
async function ouvrir(id) {
  if (MODULES[id]) return { ok: true, outil: id, nom: MODULES[id].nom, demarre: false, misAJour: false, module: true, relais: '/m/' + id + '/' }; // dans ce serveur : rien à démarrer
  if (EXTERNES[id]) { // rien à démarrer : on vérifie seulement qu'il répond
    const x = EXTERNES[id];
    if (!(await repond(x.port))) throw Object.assign(new Error(LT('neRepondPas', { x: x.nom, p: x.port })), { statut: 503 });
    return { ok: true, outil: id, nom: x.nom, demarre: false, relais: '/outil/' + id + '/', direct: 'http://127.0.0.1:' + x.port + '/' };
  }
  const o = OUTILS[id];
  if (!o) throw Object.assign(new Error('outil inconnu'), { statut: 404 });
  let demarre = false, misAJour = false, avertissement = '';
  if (!(await ping(o.port))) {
    if (!enDemarrage[id]) {
      if (!fs.existsSync(path.join(o.dossier, 'serveur.js'))) throw Object.assign(new Error(LT('serveurIntrouvable', { x: o.dossier })), { statut: 500 });
      lancerOutil(o);
      enDemarrage[id] = Date.now();
    }
    demarre = true;
    let pret = false;
    for (let i = 0; i < 30 && !pret; i++) { await dodo(500); pret = await ping(o.port); }
    delete enDemarrage[id];
    if (!pret) throw Object.assign(new Error(LT('neRepondPas15', { x: o.nom })), { statut: 504 });
  } else if (A_JOUR.has(id)) {
    const r = await (enMaj[id] || (enMaj[id] = mettreAJour(id, o).finally(() => { delete enMaj[id]; })));
    misAJour = r.misAJour; avertissement = r.avertissement || '';
  }
  return Object.assign({ ok: true, outil: id, nom: o.nom, demarre, misAJour, relais: '/outil/' + id + '/', direct: 'http://127.0.0.1:' + o.port + '/' }, avertissement ? { avertissement } : {});
}
// Même spawn qu'avant la passe OUTIL-A-JOUR. Sans WORKSHOP_NOIDLE : l'outil s'arrête tout seul ~90 s après la dernière page ouverte, comme avec son Lancer.bat.
// WORKSHOP_PORT (port de l'Accueil) n'est pas transmis : le noyau et le Catalogue le lisent comme LEUR port (une instance d'essai les lançait sur le sien).
function lancerOutil(o) {
  const env = Object.assign({}, process.env); delete env.WORKSHOP_PORT;
  const p = spawn(process.execPath, ['serveur.js'], { cwd: o.dossier, detached: true, stdio: 'ignore', windowsHide: true, env });
  p.unref();
  return p.pid;
}

// ---------- Outil à jour (passe OUTIL-A-JOUR) ----------
// Un outil déjà démarré n'était jamais remis à jour (ex. Catalogue lancé à 21 h 07, code de 21 h 24 : /validation-barre.js en 404).
// À l'ouverture, si le code de l'outil (ou du noyau partagé) est plus récent que le processus qui écoute son port, l'Accueil arrête
// ce processus (seulement lui, et seulement si sa ligne de commande est bien « node serveur.js »), relance l'outil et attend qu'il
// réponde (10 s max) avant de répondre. Échec : on ouvre l'outil tel quel, avec un avertissement. Journal : console seulement.
// Liste blanche : les outils que le Workshop démarre lui-même. JAMAIS le jeu, l'Accueil, SoulForge ni Crazy Threads.
const AJ = require('./outil-a-jour.js');
const A_JOUR = new Set(['catalogue', 'voiceforge', 'jukebox']);
const PARTAGES_NOYAU = AJ.partagesNoyau(path.join(CH.PROGRAMME, 'Core'));
const enMaj = {};
async function fraicheur(id) { // { perime, code, debut, proc } ; perime = false si on ne sait pas
  const o = OUTILS[id];
  if (!o || !A_JOUR.has(id)) return { perime: false, hors: true };
  const code = AJ.mtimeCode(o.dossier, PARTAGES_NOYAU);
  const proc = await AJ.processusPort(o.port);
  if (!proc || proc.erreur) return { perime: false, code, proc, erreur: proc ? proc.erreur : 'aucun processus sur le port ' + o.port };
  return { perime: AJ.codePlusRecent(code.ms, proc.debutMs), code, proc };
}
async function mettreAJour(id, o) {
  const f = await fraicheur(id);
  if (!f.perime) return { misAJour: false };
  const ancien = f.proc.pid, raison = path.relative(N.ENGINE, f.code.fichier) + ' (' + new Date(f.code.ms).toLocaleTimeString() + ') > processus (' + new Date(f.proc.debutMs).toLocaleTimeString() + ')';
  const echec = m => { console.log('Outil à jour : ' + o.nom + ' : ' + m + ' ; ouvert tel quel.'); return { misAJour: false, avertissement: LT('majImpossible', { x: o.nom, m }) }; };
  if (!AJ.ligneDeLOutil(f.proc.nom, f.proc.ligne, o.dossier)) return echec('le pid ' + ancien + ' sur le port ' + o.port + " n'est pas « node serveur.js », laissé tranquille");
  // Arrêt propre d'abord (/api/quitter, route de tous les outils), sinon on tue ce pid seulement.
  await new Promise(ok => { const q = http.request({ host: '127.0.0.1', port: o.port, method: 'POST', path: '/api/quitter', headers: { Host: '127.0.0.1:' + o.port, 'Content-Type': 'application/json', 'Content-Length': 2 }, timeout: 1500 }, r => { r.resume(); r.on('end', ok); });
    q.on('timeout', () => q.destroy()); q.on('error', ok); q.end('{}'); });
  const vivant = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  for (let i = 0; i < 10 && vivant(ancien); i++) await dodo(200);
  if (vivant(ancien)) { try { process.kill(ancien); } catch (e) { /* déjà parti */ } for (let i = 0; i < 10 && vivant(ancien); i++) await dodo(200); }
  if (vivant(ancien)) return echec("le pid " + ancien + " ne s'arrête pas");
  for (let i = 0; i < 10 && await ping(o.port); i++) await dodo(200); // le port se libère
  AJ.oublier(o.port);
  let nouveau = 0;
  try { nouveau = lancerOutil(o); } catch (e) { return echec('relance : ' + e.message); }
  let pret = false;
  for (let i = 0; i < 20 && !pret; i++) { await dodo(500); pret = await ping(o.port); }
  if (!pret) { console.log('Outil à jour : ' + o.nom + ' : pid ' + ancien + ' arrêté, relance (pid ' + nouveau + ') sans réponse après 10 s.'); return { misAJour: false, avertissement: LT('redemarrePasPret', { x: o.nom }) }; }
  console.log('Outil à jour : ' + o.nom + ' redémarré, pid ' + ancien + ' arrêté, nouveau pid ' + nouveau + ', raison : ' + raison + '.');
  return { misAJour: true, ancien, nouveau };
}
async function etatOutils() {
  const l = await Promise.all(Object.entries(OUTILS).map(async ([id, o]) => ({ id, nom: o.nom, port: o.port, en_ligne: await ping(o.port) })));
  if (JEU) l.push({ id: 'jeu', nom: JEU.nom, projet: JEU.projet, port: JEU.port, en_ligne: await repond(JEU.port), reseau: true });
  for (const [id, m] of Object.entries(MODULES)) l.push({ id, nom: m.nom, en_ligne: true, module: true });
  return { ok: true, outils: l };
}

// ---------- Relais HTTP : /outil/<id>/* -> 127.0.0.1:<port>/* ----------
// Les pages des outils utilisent des chemins absolus (/api/..., /workshop.css, /fichier?...). Ces requêtes arrivent
// sans le préfixe : on les reconnaît à leur Referer (/outil/<id>/...) et on les relaie au même outil.
function outilDuReferer(req) {
  const r = req.headers.referer; if (!r) return null;
  try { const u = new URL(r); const m = /^\/outil\/([a-z]+)\//.exec(u.pathname); return m && RELAIS[m[1]] ? m[1] : null; } catch (e) { return null; }
}
function relayer(req, res, id, chemin) {
  const o = RELAIS[id];
  const entetes = Object.assign({}, req.headers);
  entetes.host = '127.0.0.1:' + o.port;                       // les outils refusent un autre Host
  if (entetes.origin) entetes.origin = 'http://127.0.0.1:' + o.port; // et une autre Origin en POST
  delete entetes.referer;
  const amont = http.request({ host: '127.0.0.1', port: o.port, method: req.method, path: chemin, headers: entetes }, r => {
    const h = Object.assign({}, r.headers);
    if (h.location && h.location.startsWith('/')) h.location = '/outil/' + id + h.location;
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  amont.on('error', () => {
    if (res.headersSent) return res.end();
    N.envoyer(res, 502, { erreur: LT('ferme', { x: o.nom }) });
  });
  req.pipe(amont);
}

// ---------- Wishlist : 3 colonnes, depuis taches.db (mapping : voir wishlist() plus bas et LISEZMOI.md) ----------
// Questions de l'observateur (auteur « Atelier », anciens noms d'auteur du réglage observateur encore reconnus) : jamais comptées dans l'état « en attente » d'un bot.
const coupe = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// État des registres : lu DIRECTEMENT dans les fichiers par l'observateur (observateur.js, mêmes lecteurs que la liste de tâches,
// donnees.js), relu seulement quand un registre change (fs.watch + ronde de 500 ms). Plus d'aller-retour HTTP ni de cache de 5 s.
const O = require('./observateur.js')(N);
function lireEtat() { return Promise.resolve(O.etat()); }
// Tableau (fondation BD, étape 4) : construit depuis taches.db seulement.
//   tâche de la wishlist (doc) : envoyee -> À faire ; recue, en-cours -> En cours ; bloquee -> Bloquées (colonne à part, T-000644) ; finie, validee -> À valider
//   tâche de bot (hors wishlist) : même règle, section « Tâches des bots » ; jetee, fusionnee et décisions archivées : hors tableau.
//   decision = dernier geste de Steve encore valable (historique de la base) ; une tâche validee sans geste compte « valider ».
// Même forme JSON et mêmes clés (cle) qu'avant : accueil.js n'a pas à changer. L'ordre suit taches.db (n / section).
const COLONNE = ET.COLONNE_ACCUEIL.depuisTache; // état de la base -> colonne (noyau/etats.js ; jetee, fusionnee : hors tableau)
const sansEtat = l => String(l || '').replace(/\s*\|\s*Etat\s*:?.*$/i, '').trim(); // comme le lecteur de WISHLIST.md
async function wishlist() {
  let etat = null;
  try { etat = await lireEtat(); } catch (e) { etat = null; }
  let lignes, G;
  try { lignes = TB.tableau(); G = TB.gestesTri(); }
  catch (e) { return { ok: false, erreur: 'taches.db illisible : ' + e.message, colonnes: { afaire: [], encours: [], bloquees: [], avalider: [] } }; }
  const W = (etat && etat.wishlist) || {};
  const ordre = new Map(), extra = new Map(); let k = 0;
  for (const s of W.sections || []) for (const i of s.items || []) { const c = K.cle(i); if (!ordre.has(c)) ordre.set(c, k++); extra.set(c, i); }
  const prises = new Map((W.prises || []).map(p => [p.id, p]));
  const col = { afaire: [], encours: [], bloquees: [], avalider: [] }, rang = new Map();
  for (const t of lignes) {
    const c = COLONNE[t.etat]; if (!c) continue;
    const enCours = c === 'encours' || c === 'bloquees';
    const d0 = enCours ? null : (G.decisions.get(t.id) || (t.etat === 'validee' ? { action: 'valider', le: t.fin || t.maj, n: null, appareil: '' } : null));
    const decision = d0 ? { action: d0.action, le: d0.le, n: d0.n, appareil: d0.appareil } : null;
    if (t.doc) {
      const plein = sansEtat(t.ligne || t.titre), cle = t.cle || t.id, i = extra.get(cle) || {}, id = K.idPropre(plein) || (/^t[0-9a-f]{10}$/.test(t.id) ? '' : t.id); // id propre, sinon le nom de la base (POKE...), jamais un hash
      const pr = prises.get(id) || prises.get(t.id);
      const o = { id, cle, texte: coupe(plein, 260), section: coupe(t.section, 80), bot: (enCours ? t.pris_par : '') || (pr && pr.bot) || '', responsable: coupe(i.responsable, 60), source: 'wishlist', prise: !!pr, decision };
      rang.set(o, ordre.has(cle) ? ordre.get(cle) : 1e6 + t.n); col[c].push(o);
    } else {
      if (t.source === 'import') continue; // décisions archivées (sorties de la wishlist avant la base) et enfants fusionnés
      const o = { id: t.id, cle: t.id, texte: coupe(t.titre, 260) + (t.etat === ET.TACHE.BLOQUEE ? ' (' + ET.TACHE.nomDe(t.etat) + ')' : ''), section: LT('section'), bot: t.pris_par || '', source: 'taches', decision };
      rang.set(o, 2e6 + t.n); col[c].push(o);
    }
  }
  for (const c of Object.keys(col)) col[c].sort((a, b) => rang.get(a) - rang.get(b));
  return { ok: true, erreur: W.ok === false ? (W.erreur || 'wishlist illisible') : '', projet: (etat && etat.paliers && etat.paliers.projet) || '', colonnes: col,
    tri: { ok: true, erreur: '', gestes: G.gestes, fichier: path.relative(CH.ENGINE, path.join(CH.DONNEES_DEFAUT, 'taches.db')).split(path.sep).join('/'), resolution: {}, via: {}, ambigues: [], doublons: [] },
    ecriture: true, ecriture_note: LT('ecritureNote') };
}
function clientPrive(req) { // la route d'écriture : réseau privé seulement (adresse réelle de la connexion, pas un en-tête)
  const a = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  return a === '::1' || ipv4Privee(a);
}
function lireCorps(req, max) {
  return new Promise((ok, ko) => { let t = '', n = 0;
    req.on('data', x => { n += x.length; if (n > max) { ko(Object.assign(new Error('corps trop gros'), { statut: 413 })); req.destroy(); } else t += x; });
    req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { ko(Object.assign(new Error('JSON illisible'), { statut: 400 })); } }); req.on('error', ko); });
}
const ouvertesDe = W => W.colonnes.encours.concat(W.colonnes.bloquees || []); // tâches ouvertes d'un bot : en cours ET bloquées (la colonne Bloquées du tiroir est à part, T-000644)
// Équipe : ce que chaque bot fait, d'après la liste de tâches (prises, lignes « [~] » avec responsable, tâches de taches.db).
async function equipe() {
  const W = await wishlist();
  const parBot = {};
  for (const i of ouvertesDe(W)) {
    const qui = i.bot || i.responsable; if (!qui) continue;
    for (const b of String(qui).split(/,|;|\/| et /)) {
      const k = b.trim().toLowerCase(); if (!k) continue;
      (parBot[k] = parBot[k] || []).push({ id: i.id, texte: coupe(i.texte, 120) });
    }
  }
  return { ok: W.ok, erreur: W.erreur, enCours: parBot };
}

// Bureau : état de chaque bot, sans hooks, d'après ce qui existe déjà (aucune écriture).
//   travaille = une tâche en cours à son nom (prise dans taches.db, « - [~] » de la wishlist avec responsable, tâche en-cours)
//   attente   = une question à Steve sans réponse (taches.db, table questions), ou une tâche finie dans taches.db
//   repos     = sinon
// Les noms viennent de la page (postes.js) : ?bots=cle:Nom,autre-cle:Autre Nom|Alias
// Passes de code en cours : processus « claude -p » vivants, hors coquilles,
// mais on garde la ligne de commande pour savoir QUI fait la passe (son nom y figure). Lecture seule, asynchrone, relue au plus toutes les 20 s.
// Les lignes de commande ne quittent jamais le serveur (elles peuvent contenir un prompt) : seul un compte par bot est renvoyé.
let cachePasses = { t: 0, v: [], p: null };
function lignesPasses() {
  if (process.env.ACCUEIL_PASSES !== undefined) return Promise.resolve(String(process.env.ACCUEIL_PASSES).split('||').filter(Boolean)); // tests
  if (process.platform !== 'win32') return Promise.resolve([]);
  if (Date.now() - cachePasses.t < 20000) return Promise.resolve(cachePasses.v);
  if (cachePasses.p) return cachePasses.p;
  const ps = "Get-CimInstance Win32_Process | Where-Object { $_.Name -notmatch '^(cmd|powershell|pwsh|conhost)\\.exe$' -and $_.CommandLine -match 'claude' -and $_.CommandLine -cmatch '\\s-p\\s' } | ForEach-Object { ($_.CommandLine -replace '\\s+', ' ') }";
  cachePasses.p = new Promise(ok => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { timeout: 20000, encoding: 'utf8', windowsHide: true }, (err, out) => {
    const v = err ? [] : String(out || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    cachePasses = { t: Date.now(), v, p: null, erreur: err ? err.message : '' }; ok(v);
  }));
  return cachePasses.p;
}
// Attribution d'une question : seul le vrai auteur compte ; on retire les mentions entre parenthèses (« via un autre bot », « relevé du 14 h 16 »).
const auteurQuestion = q => String(q.de || '').replace(/\s*\([^)]*\)/g, '').trim();

async function bureau(botsParam) {
  const bots = String(botsParam || '').split(',').map(x => x.split(':')).filter(x => x[0] && x[1]).slice(0, 40)
    .map(([cle, noms]) => ({ cle, re: new RegExp('(^|[^\\p{L}])(' + noms.split('|').map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')([^\\p{L}]|$)', 'iu') }));
  let etat = null, erreur = '';
  try { etat = await lireEtat(); } catch (e) { erreur = 'Registres illisibles : ' + e.message; }
  const W = await wishlist();
  const A = (etat && etat.aRepondre) || {};
  const repondues = new Set((A.reponses || []).map(r => r.id));
  const ouvertes = (A.questions || []).filter(q => !repondues.has(q.id));
  const T = (etat && Array.isArray(etat.taches)) ? etat.taches : [];
  const passes = await lignesPasses();
  // Demandes de validation ouvertes (sceau ✔ au-dessus du bot) : n'influencent pas l'état du bot (un bot n'attend jamais une validation).
  let vals = []; try { vals = V.ouvertes().map(V.vue).map(d => ({ id: d.id, souhait: d.souhait, outil: d.outil, cible: d.cible, texte: d.texte, quand: d.quand, bot: d.bot, existe: d.existe })); } catch (e) { vals = []; }
  const res = {};
  for (const b of bots) {
    const enCours = ouvertesDe(W).filter(i => b.re.test(i.bot || '') || b.re.test(i.responsable || ''))
      .map(i => ({ id: i.id, texte: coupe(i.texte, 160), section: i.section, source: i.source }));
    const questions = ouvertes.filter(q => !QO.estAuteurObservateur(q.de) && b.re.test(auteurQuestion(q))).map(q => ({ id: q.id, texte: coupe(q.question, 160) }));
    const finies = T.filter(t => t.etat === 'fini' && b.re.test(t.bot || '')).map(t => ({ id: t.id, texte: coupe(t.titre, 160) }));
    // « Actif » (sert aux bots itinérants, présents seulement quand ils travaillent) : une passe de code à son nom,
    // une prise à son nom, une tâche en cours ou bloquée à son nom (taches.db), ou un souhait En cours qui le nomme.
    const actifs = [];
    const nPasses = passes.filter(l => b.re.test(l)).length;
    if (nPasses) actifs.push({ source: 'passe', texte: nPasses + ' passe(s) de code en cours' });
    for (const i of ouvertesDe(W)) {
      const sien = b.re.test(i.bot || '') || b.re.test(i.responsable || '');
      if (i.source === 'taches' && sien) actifs.push({ source: 'tache', id: i.id, texte: coupe(i.texte, 160) });
      else if (i.source === 'wishlist' && i.prise && b.re.test(i.bot || '')) actifs.push({ source: 'prise', id: i.id, texte: coupe(i.texte, 160) });
      else if (i.source === 'wishlist' && (sien || b.re.test(i.texte || ''))) actifs.push({ source: 'wishlist', id: i.id, texte: coupe(i.texte, 160) });
    }
    res[b.cle] = { etat: enCours.length ? 'travaille' : (questions.length || finies.length) ? 'attente' : 'repos', enCours: enCours.slice(0, 12), nEnCours: enCours.length, questions: questions.slice(0, 6), nQuestions: questions.length, finies: finies.slice(0, 6),
      actif: actifs.length > 0, sources: actifs.slice(0, 8), nPasses };
    const v = vals.filter(d => b.re.test(d.bot)); if (v.length) { res[b.cle].validations = v.slice(0, 12); res[b.cle].nValidations = v.length; }
  }
  let rythme = null;
  try { const R = G.lireVitesse(); const m = R.modes[R.mode] || {}; rythme = { mode: R.mode, nom: m.nom || R.mode, couleur: m.couleur || '#888', note: R.note || '', depuis: R.depuis, tokens: R.tokens || [], tokensPossibles: R.tokensPossibles || {}, exceptions: (R.exceptions || []).map(x => x.qui + ' en ' + x.mode), exceptionsDetail: (R.exceptions || []).map(x => ({ qui: x.qui, mode: x.mode })) }; }
  catch (e) { rythme = { mode: '?', nom: 'illisible', couleur: '#888', note: e.message, exceptions: [] }; }
  // Marqueur CLI (observateur, relevé 10 s) : cli = { <bot>: { outil, depuis, passe } }
  const C = O.cli();
  return { ok: !erreur && W.ok, erreur: erreur || W.erreur || '', bots: res, rythme, questionsOuvertes: ouvertes.length, cli: C.parBot, le: new Date().toISOString() };
}

// ---------- Flux en direct (SSE) ----------
// /api/flux : un événement « bureau » ne contient que ce qui a changé (bots modifiés, rythme, compteurs) ; « conflits » la liste complète.
// Le bureau est recalculé seulement quand un registre change, plus une fois toutes les 20 s (passes de code : processus, pas fichiers).
const BOTS_DEFAUT = (() => { const P = (() => { try { const vm = require('vm'), c = { window: {} }; vm.runInNewContext(fs.readFileSync(FICHIER_POSTES, 'utf8'), c); const NB = require('./noms-bots.js'); return NB.completer(c.window.POSTES, NB.table()); } catch (e) { return {}; } })(); // noms : table bots
  const l = [], S = P.scene && Array.isArray(P.scene.elements) && P.scene.elements.length ? P.scene : null; // même règle que la page (bureau.js : SC)
  if (S) { for (const e of S.elements) if (e.bot) l.push(e.id + ':' + [e.bot.nom].concat(e.bot.alias || []).join('|')); return l.join(','); }
  for (const p of P.postes || []) if (p.bot) l.push(p.bot.cle + ':' + [p.bot.nom].concat(p.bot.alias || []).join('|'));
  for (const it of P.itinerants || []) l.push(it.cle + ':' + [it.nom].concat(it.alias || []).join('|'));
  return l.join(','); })();
// Urgences (piton « ⚡ Wish urgent » / case « ⚡ Urgent ») : tâches ouvertes de priorité 1 du bot dans taches.db (celles qu'il tient ou de son rôle : taches.js mes).
// Ajoutées APRÈS bureau() (qui ne change pas) : urgentes [{ id, texte }] + nUrgentes, seulement quand il y en a (sinon forme inchangée).
function avecUrgences(B) {
  try {
    for (const k of Object.keys((B && B.bots) || {})) {
      const L = TB.mes(k).filter(t => t.priorite === 1);
      if (L.length) Object.assign(B.bots[k], { urgentes: L.slice(0, 6).map(t => ({ id: t.id, texte: coupe(t.titre, 160) })), nUrgentes: L.length });
    }
  } catch (e) { /* taches.db illisible : pas de marqueur, le reste du bureau passe */ }
  return B;
}
// Statut (face) des bots : la base SEULE (noyau/statut-bots.js), posé APRÈS bureau() (qui ne change pas) et remplace son état déduit
// (wishlist, lignes « responsable », 60 dernières tâches, passes « claude -p »). Les champs lus par la page gardent leur nom :
// etat (travaille | attente | repos), enCours, questions, finies, actif, sources ; en plus : bloquees, statutSource.
function avecComptesRendus(B) {
  if (!B) return B;
  try { B.comptesRendus = TB.bullesScene(); } catch (e) { B.comptesRendus = []; }
  return B;
}
// Présence : une passe ouverte dans taches.db = au travail (noyau/statut-bots.js) ; le CLI vivant ne sert qu'au nuage ☁️.
function avecStatutsBase(B) {
  let M = null;
  const S = ET.STATUT_BOT, cles = Object.keys((B && B.bots) || {});
  try { M = SB.statuts({ bots: cles }); } catch (e) { if (B) { B.ok = false; B.erreur = LT('tachesIllisible', { e: e.message }); } }
  for (const k of cles) {
    const d = SB.de(M, k), b = B.bots[k];
    Object.assign(b, { etat: M ? d.statut : S.REPOS, enCours: d.enCours.slice(0, 12), nEnCours: d.nEnCours, bloquees: d.bloquees.slice(0, 6), nBloquees: d.nBloquees,
      questions: d.questions.slice(0, 6), nQuestions: d.nQuestions, finies: d.finies.slice(0, 6), nFinies: d.nFinies, contact: d.contact || '',
      actif: M ? d.statut !== S.REPOS : false, sources: d.enCours.concat(d.bloquees).slice(0, 8).map(x => ({ source: 'tache', id: x.id, texte: x.texte })), statutSource: 'taches.db' });
  }
  return B;
}
// Compteurs du haut (À faire · En cours · À valider) : la base, exactement les colonnes du tableau (wishlist(), taches.db) ; plus WISHLIST.md.
async function compteWishlist() { const W = await wishlist(); const C = W.colonnes || {}; return { afaire: (C.afaire || []).length, encours: (C.encours || []).length, bloquees: (C.bloquees || []).length, avalider: (C.avalider || []).length }; }
const clients = new Set();
let dernier = null, dernierMs = 0;
function diffuser(evt, data) { const t = 'event: ' + evt + '\ndata: ' + JSON.stringify(data) + '\n\n'; for (const r of clients) r.write(t); }
const egal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function recalculer(cause) {
  const t0 = Date.now();
  const B = avecComptesRendus(avecUrgences(avecStatutsBase(await bureau(BOTS_DEFAUT))));
  const compte = await compteWishlist();
  const d = { le: B.le, cause, ms: Date.now() - t0 };
  if (!dernier) Object.assign(d, { complet: true, bots: B.bots, rythme: B.rythme, questionsOuvertes: B.questionsOuvertes, wishlist: compte, erreur: B.erreur, cli: B.cli, comptesRendus: B.comptesRendus });
  else {
    if (!egal(B.cli, dernier.cli)) d.cli = B.cli;
    const bots = {}; for (const k in B.bots) if (!egal(B.bots[k], dernier.bots[k])) bots[k] = B.bots[k];
    if (Object.keys(bots).length) d.bots = bots;
    if (!egal(B.rythme, dernier.rythme)) d.rythme = B.rythme;
    if (B.questionsOuvertes !== dernier.questionsOuvertes) d.questionsOuvertes = B.questionsOuvertes;
    if (!egal(compte, dernier.compte)) d.wishlist = compte;
    if (B.erreur !== dernier.erreur) d.erreur = B.erreur;
    if (!egal(B.comptesRendus, dernier.comptesRendus)) d.comptesRendus = B.comptesRendus;
  }
  const change = d.complet || d.bots || d.rythme || d.questionsOuvertes !== undefined || d.wishlist || d.erreur !== undefined || d.cli || d.comptesRendus;
  dernier = { bots: B.bots, rythme: B.rythme, questionsOuvertes: B.questionsOuvertes, compte, erreur: B.erreur, cli: B.cli, comptesRendus: B.comptesRendus }; dernierMs = d.ms;
  if (change && !d.complet) diffuser('bureau', d);
}
O.ev.on('change', c => { recalculer(c.registres.join(', ')).catch(() => {}); });
O.ev.on('conflits', l => diffuser('conflits', { conflits: l, reference: O.reference().etat }));
O.ev.on('cli', () => { recalculer('marqueur CLI').catch(() => {}); }); // un CLI démarre ou se ferme (relevé 10 s)
// Passe oubliée (CLI fini, passe encore ouverte) : plus de relance à part ; le bail l'expire, la tâche redevient à faire et l'horloge la redonne.
setInterval(() => { if (clients.size) recalculer('20 s (passes de code)').catch(() => {}); }, 20000);
// Demandes de validation : la base seule (le signal d'export de l'observateur relance le calcul ; plus de copie surveillée depuis le 22 nov. 2026).
recalculer('démarrage').catch(() => {});
setInterval(() => { for (const r of clients) r.write(': battement\n\n'); }, 25000);

// ---------- Publication des conflits NOUVEAUX dans la liste de tâches (taches.js, questionBot : comme `bot.js question`) + webhook optionnel ----------
// Seuls les conflits rouges jamais publiés partent (jamais reference-absente/illisible, jamais une résolution).
// Regroupés : une question par fenêtre de 60 s (10 détaillés, puis un compte), 20 questions par jour au plus.
// Ids publiés mémorisés dans conflits-publies.json (hors git) : un redémarrage ne republie rien.
const PUB = {
  fichier: process.env.ACCUEIL_PUBLIES ? path.resolve(process.env.ACCUEIL_PUBLIES) : path.join(CH.DONNEES_DEFAUT, 'conflits-publies.json'),
  webhook: process.env.ACCUEIL_WEBHOOK ? path.resolve(process.env.ACCUEIL_WEBHOOK) : path.join(N.ENGINE, '.keys', 'atelier-webhook.json'),
  fenetre: parseInt(process.env.ACCUEIL_FENETRE_MS || '60000', 10), plafond: 20, detail: 10,
  de: QO.AUTEUR_ATELIER,
};
// Instance d'essai : SEULEMENT par ACCUEIL_ESSAI=1, jamais déduite du port (la tâche planifiée donne WORKSHOP_PORT=48000 à la vraie instance).
const ESSAI = process.env.ACCUEIL_ESSAI === '1';
const jourTo = () => new Date().toLocaleDateString('sv-SE', { timeZone: FUSEAU }); // AAAA-MM-JJ de la machine
function lirePublies() {
  try { const o = JSON.parse(fs.readFileSync(PUB.fichier, 'utf8').replace(/^\uFEFF/, '')); return { format: 1, ids: o.ids || {}, jours: o.jours || {} }; }
  catch (e) { return { format: 1, ids: {}, jours: {} }; }
}
function ecrirePublies(o) {
  const tmp = PUB.fichier + '.' + process.pid + '.tmp';
  try { fs.writeFileSync(tmp, JSON.stringify(o, null, 2) + '\n', 'utf8'); fs.renameSync(tmp, PUB.fichier); } catch (e) { try { fs.unlinkSync(tmp); } catch (x) { /* rien */ } }
}
let publies = lirePublies();
const enAttente = new Map(); // id -> conflit (vu nouveau, pas encore publié)
let minuteriePub = null;
const aPublier = c => c && c.niveau !== 'jaune' && c.niveau !== 'avertissement' && !/^reference-/.test(c.type); // niveau avertissement : reste dans conflits.json et l'Accueil, n'est pas publié comme question
function examinerConflits(l) {
  if (ESSAI) return; // instance d'essai (ACCUEIL_ESSAI=1) : ne publie pas de questions dans la vraie base
  for (const c of l) if (aPublier(c) && !publies.ids[c.id] && !enAttente.has(c.id)) enAttente.set(c.id, c);
  if (enAttente.size && !minuteriePub) minuteriePub = setTimeout(viderFenetre, PUB.fenetre);
}
function postJson(u, corps, entetes, ms) {
  const mod = u.protocol === 'https:' ? require('https') : http;
  const data = Buffer.from(JSON.stringify(corps), 'utf8');
  return new Promise((ok, ko) => {
    const r = mod.request(u, { method: 'POST', timeout: ms, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': data.length }, entetes || {}) }, res => {
      let t = ''; res.setEncoding('utf8'); res.on('data', x => { if (t.length < 65536) t += x; }); res.on('end', () => ok({ code: res.statusCode, texte: t }));
    });
    r.on('timeout', () => r.destroy(new Error('délai de ' + ms + ' ms dépassé'))); r.on('error', ko); r.end(data);
  });
}
function lienListe() { return 'http://' + (ipLan() || '127.0.0.1') + ':' + port + '/api/conflits'; }
function questionPour(lot) {
  const n = lot.length, un = c => c.type + ' « ' + c.chemin + ' » (id ' + c.id + ')';
  let q = (n === 1 ? 'Nouveau conflit vu' : n + ' nouveaux conflits vus') + " par l'observateur du Workshop : " + lot.slice(0, 3).map(un).join(' ; ') + (n > 3 ? ' ; +' + (n - 3) + ' autre(s)' : '') + '.';
  const fin = ' Liste : ' + lienListe();
  if (q.length + fin.length > 1000) q = q.slice(0, 1000 - fin.length - 1) + '…';
  const lignes = ["Le Workshop observe seulement : il ne déplace, ne renomme et n'efface aucun fichier.", ''];
  lot.slice(0, PUB.detail).forEach((c, k) => lignes.push((k + 1) + '. id ' + c.id + ' · ' + c.type, '   Chemin : ' + c.chemin, '   Règle : ' + c.regle, '   Bot probable : ' + (c.bot || '(inconnu)')));
  if (n > PUB.detail) lignes.push('', '+ ' + (n - PUB.detail) + ' autre(s) conflit(s) nouveau(x), détail dans la liste.');
  lignes.push('', 'Liste complète (à jour) : ' + lienListe() + ' · fichier : ' + path.relative(CH.ENGINE, path.join(CH.DONNEES_DEFAUT, 'conflits.json')).split(path.sep).join('/'));
  return { de: PUB.de, question: q + fin, contexte: lignes.join('\n').slice(0, 3000) };
}
async function viderFenetre() {
  minuteriePub = null;
  // Seulement ce qui est encore là : un conflit apparu puis réglé dans la fenêtre ne part pas.
  const presents = new Set(O.conflits().map(c => c.id));
  for (const id of [...enAttente.keys()]) if (!presents.has(id)) enAttente.delete(id);
  const lot = [...enAttente.values()];
  if (!lot.length) return;
  const replanifier = () => { if (!minuteriePub) minuteriePub = setTimeout(viderFenetre, PUB.fenetre); };
  const jour = jourTo();
  if ((publies.jours[jour] || 0) >= PUB.plafond) { console.log('Publication : plafond de ' + PUB.plafond + ' questions atteint pour ' + jour + ', ' + lot.length + ' conflit(s) en attente.'); return replanifier(); }
  let q;
  try { q = TB.questionBot(questionPour(lot)); } // l'Accueil l'inscrit lui-même dans la liste de tâches : plus de serveur au milieu
  catch (e) { console.log('Publication : la liste de tâches refuse (' + e.message + '), nouvel essai à la fenêtre suivante.'); return replanifier(); }
  const qid = q && q.id || '';
  const le = new Date().toISOString();
  for (const c of lot) { publies.ids[c.id] = { le, question: qid }; enAttente.delete(c.id); }
  publies.jours = { [jour]: (publies.jours[jour] || 0) + 1 }; // on ne garde que le jour courant
  ecrirePublies(publies);
  console.log('Publication : ' + lot.length + ' conflit(s) dans la liste de tâches, question ' + (qid || '?') + '.');
  webhook(lot);
  if (enAttente.size) replanifier();
}
// Webhook : seulement si .keys/atelier-webhook.json existe ({ url, entetes }). Un seul essai (5 s). L'url et les en-têtes ne sont jamais journalisés.
function webhook(lot) {
  let cfg; try { cfg = JSON.parse(fs.readFileSync(PUB.webhook, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { if (e.code !== 'ENOENT') console.log('Webhook : fichier de configuration illisible, ignoré.'); return; }
  let u; try { u = new URL(cfg.url); if (!/^https?:$/.test(u.protocol)) throw new Error(); } catch (e) { console.log('Webhook : url invalide, ignoré.'); return; }
  const entetes = {}; for (const [k, v] of Object.entries(cfg.entetes || {})) if (typeof v === 'string') entetes[k] = v;
  postJson(u, { source: 'atelier-accueil', conflits: lot.map(c => ({ id: c.id, niveau: c.niveau === 'jaune' ? 'jaune' : 'rouge', type: c.type, chemin: c.chemin, regle: c.regle, bot: c.bot, depuis: c.depuis })), liste: lienListe() }, entetes, 5000)
    .then(r => console.log('Webhook : réponse ' + r.code + '.'), e => console.log('Webhook : échec (' + (e.code || 'erreur') + '), pas de relance.'));
}
O.ev.on('conflits', examinerConflits);
// Même événement : fermer les questions de l'observateur dont plus aucun conflit cité n'est ouvert.
// Anti-rebond : un paquet de signaux ne balaie qu'une fois. Le papier doit être « ok » (questions-observateur.js). Rien n'est publié.
let minuterieFermeture = null;
function planifierFermetureObservateur() {
  if (minuterieFermeture) clearTimeout(minuterieFermeture);
  minuterieFermeture = setTimeout(fermerQuestionsObservateur, 400);
  if (minuterieFermeture.unref) minuterieFermeture.unref();
}
function fermerQuestionsObservateur() {
  minuterieFermeture = null;
  let fermees = [];
  try {
    fermees = QO.fermerDisparus({
      questions: TB.questions({ ouvertes: true }),
      conflits: O.conflits(),
      referenceEtat: O.reference().etat,
      repondre: (id, texte, qui) => TB.repondre(id, texte, qui),
    });
  } catch (e) { console.log('Fermeture des questions de l\'observateur : ' + (e && e.message)); return; }
  if (fermees.length) console.log('Observateur : ' + fermees.length + ' question(s) fermée(s), conflits cités disparus.');
}
O.ev.on('conflits', planifierFermetureObservateur);

function flux(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 2000\n\n');
  clients.add(res);
  req.on('close', () => clients.delete(res));
  // À la connexion : tout l'état (le client part de là, puis ne reçoit que les différences).
  bureau(BOTS_DEFAUT).then(B => avecComptesRendus(avecUrgences(avecStatutsBase(B)))).then(async B => { const compte = await compteWishlist();
    res.write('event: bureau\ndata: ' + JSON.stringify({ complet: true, le: B.le, cause: 'connexion', bots: B.bots, rythme: B.rythme, questionsOuvertes: B.questionsOuvertes, wishlist: compte, erreur: B.erreur, cli: B.cli, comptesRendus: B.comptesRendus }) + '\n\n');
    res.write('event: conflits\ndata: ' + JSON.stringify({ conflits: O.conflits(), reference: O.reference().etat }) + '\n\n'); }).catch(() => {});
}

// ---------- Classeur (lecture seule) ----------
function listerTiroir(id, sous) {
  const t = TIROIRS[id]; if (!t) throw Object.assign(new Error('tiroir inconnu'), { statut: 404 });
  sous = String(sous || '').replace(/\\/g, '/');
  if (sous.split('/').includes('..')) throw Object.assign(new Error(LT('cheminRefuse')), { statut: 403 });
  const dir = path.resolve(t.dossier, sous);
  if (dir !== t.dossier && !dir.startsWith(t.dossier + path.sep)) throw Object.assign(new Error(LT('cheminRefuse')), { statut: 403 });
  let noms; try { noms = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return { ok: false, tiroir: id, titre: t.titre, erreur: 'illisible : ' + (e.code || e.message), entrees: [] }; }
  const entrees = [];
  for (const d of noms) {
    if (d.name.startsWith('.')) continue;
    let st; try { st = fs.statSync(path.join(dir, d.name)); } catch (e) { continue; }
    const e = { nom: d.name, dossier: d.isDirectory(), taille: d.isDirectory() ? 0 : st.size, modifie: st.mtime.toISOString() };
    if (e.dossier) { try { e.n = fs.readdirSync(path.join(dir, d.name)).length; } catch (x) { e.n = 0; } }
    entrees.push(e);
  }
  // « Par importance » (passe 1) : dossiers d'abord, puis le plus récemment modifié en premier.
  entrees.sort((a, b) => (b.dossier - a.dossier) || (b.modifie < a.modifie ? -1 : b.modifie > a.modifie ? 1 : 0));
  return { ok: true, tiroir: id, titre: t.titre, chemin: path.relative(N.ENGINE, dir), sous, entrees: entrees.slice(0, 300), total: entrees.length };
}

// ---------- Serveur ----------
async function api(req, res, u) {
  const p = u.pathname; const E = (code, o) => N.envoyer(res, code, o);
  if (req.method === 'GET' && p === '/api/ping') return E(200, { ok: true, outil: 'Accueil' });
  if (req.method === 'GET' && p === '/api/version') return E(200, { ok: true, code: codeDuFront() });
  if (req.method === 'GET' && p === '/api/outils') return E(200, await etatOutils());
  if (req.method === 'GET' && p === '/api/wishlist') return E(200, await wishlist());
  if (req.method === 'GET' && p === '/api/etats') return E(200, Object.assign({ ok: true }, ET.publique())); // états officiels (noyau/etats.js), lecture seule : libellés de la page
  if (req.method === 'GET' && p === '/api/equipe') return E(200, await equipe());
  if (req.method === 'GET' && p === '/api/flux') return flux(req, res);
  if (req.method === 'GET' && p === '/api/conflits') return E(200, { ok: true, reference: O.reference().etat, fichier: path.relative(N.ENGINE, O.fichierConflits).split(path.sep).join('/'), conflits: O.conflits() });
  if (req.method === 'GET' && p === '/api/arborescence') return E(200, Object.assign({ ok: true }, O.reference(), { observateur: O.stats(), clientsFlux: clients.size, dernierCalculMs: dernierMs }));
  if (req.method === 'GET' && p === '/api/arbre') return E(200, O.arbre(u.searchParams.get('sous')));
  if (req.method === 'GET' && p === '/api/bureau') return E(200, avecUrgences(avecStatutsBase(await bureau(u.searchParams.get('bots')))));
  if (req.method === 'GET' && p === '/api/statuts-bots') { try { return E(200, { ok: true, source: 'taches.db', regle: ET.STATUT_BOT.ou, bots: SB.statuts() }); } catch (e) { return E(503, { ok: false, erreur: 'taches.db illisible : ' + e.message }); } }
  if (p === '/api/classeur/personnages' || p.startsWith('/api/classeur/personnages/')) {
    if (req.method !== 'GET') { req.resume(); return E(405, { ok: false, erreur: LT('persosLecture') }); }
    const mPort = /^\/api\/classeur\/personnages\/([^/]+)\/portrait$/.exec(p);
    if (mPort) {
      const r = P.portrait(decodeURIComponent(mPort[1]));
      if (!r || !r.cheminAbsolu) return E(404, { ok: false, erreur: LT('pasPortrait') });
      return servir(res, r.cheminAbsolu, r.type);
    }
    const mSec = /^\/api\/classeur\/personnages\/([^/]+)\/sections\/([^/]+)$/.exec(p);
    if (mSec) return E(200, P.lireSection(decodeURIComponent(mSec[1]), decodeURIComponent(mSec[2])));
    const mFiche = /^\/api\/classeur\/personnages\/([^/]+)$/.exec(p);
    if (mFiche) return E(200, P.lireFiche(decodeURIComponent(mFiche[1])));
    if (p === '/api/classeur/personnages') return E(200, P.lireListe());
    return E(404, { ok: false, erreur: 'route inconnue' });
  }
  // Tiroir « Règles et décisions » : AVANT la route générique des tiroirs (aucun chemin lu). Lecture seule : POST/PUT… refusés.
  if (p === '/api/classeur/regles') {
    if (req.method !== 'GET') { req.resume(); return E(405, { ok: false, erreur: LT('reglesLecture') }); }
    try { return E(200, CL.lecture({ bot: u.searchParams.get('bot'), projet: u.searchParams.get('projet'), enQuestion: u.searchParams.get('etat') === ET.REGLE.EN_QUESTION })); }
    catch (e) { return E(e.statut === 400 ? 400 : 500, { ok: false, erreur: e.message }); }
  }
  if (req.method === 'GET' && p === '/api/classeur') return E(200, { ok: true, tiroirs: Object.entries(TIROIRS).map(([id, t]) => ({ id, titre: t.titre, chemin: path.relative(N.ENGINE, t.dossier) })) });
  if (req.method === 'GET' && p.startsWith('/api/classeur/')) return E(200, listerTiroir(p.slice(14), u.searchParams.get('sous')));
  if (req.method === 'GET' && p === '/api/wishlist/journal') { // gestes de Steve, depuis l'historique de taches.db (le plus récent en haut)
    const G = TB.gestesTri();
    return E(200, { ok: true, erreur: '', fichier: path.relative(CH.ENGINE, path.join(CH.DONNEES_DEFAUT, 'taches.db')).split(path.sep).join('/'), resolution: {}, entrees: G.entrees.slice(-300).map(e => Object.assign({ annulee_par: null, resolution: null }, e)).reverse() });
  }
  if (req.method === 'POST' && p === '/api/wishlist/geste') {
    if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
    const c = (await lireCorps(req, 4096)) || {};
    // Geste de Steve -> taches.db (qui = atelier, en son nom) : valider -> validee, jeter -> jetee, garder / plus-tard -> sous-ligne datée
    // (+ priorité basse), annuler -> état d'avant. taches-export.json se refait seul. Plus de WISHLIST.md ni de journal à côté.
    const entree = TB.trier({ id: c.id, action: c.action, annule: c.annule, appareil: c.appareil, qui: 'atelier' });
    console.log('Tri wishlist : n° ' + entree.n + ' ' + entree.action + ' ' + entree.id + ' (' + entree.appareil + ')');
    diffuser('tri', { n: entree.n, id: entree.id, action: entree.action });
    return E(200, { ok: true, entree });
  }
  // Panneau d'un bot : ✓ (valider une tâche finie), rouvrir (raison obligatoire), nouvelle demande de Steve. Mêmes protections que le tri
  // (réseau privé, adresse réelle de la connexion ; Origin vérifiée pour tout POST). qui = atelier, au nom de Steve.
  if (req.method === 'GET' && p === '/api/taches/projets') return E(200, { ok: true, projets: TB.projets() });
  // Genie (noyau/genie.js) : les questions que pose la base. Lecture : ouvertes ; réponse de Steve (qui = atelier) : mêmes protections.
  if (req.method === 'GET' && p === '/api/questions') return E(200, { ok: true, questions: TB.questions({ ouvertes: true }).map(q => Object.assign({}, q, { signal: QO.estAuteurObservateur(q.de) })) }); // signal = vu par l'observateur (T-000643) : jamais compté comme une attente de Steve
  {
    const m = req.method === 'POST' && /^\/api\/questions\/(Q-\d{1,8})\/repondre$/i.exec(p);
    if (m) {
      if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
      const c = (await lireCorps(req, 16384)) || {};
      // Genie : c.choix (une clé). Question d'un bot : c.choix (choix:N) ou c.texte (réponse libre de Steve), notée sur sa tâche.
      const r = TB.repondre(m[1], c.texte !== undefined ? c.texte : c.choix, 'atelier');
      console.log('Genie : ' + r.repondue + ' -> ' + r.reponse + ' (' + TB.phraseSouhait(r) + ')');
      diffuser('tri', { question: r.question, reponse: r.reponse });
      recalculer('question ' + r.question).catch(() => {});
      return E(200, { ok: true, resultat: r, phrase: TB.phraseSouhait(r) });
    }
  }
  {
    const m = req.method === 'POST' && /^\/api\/taches\/([^/]{1,60})\/(valider|rouvrir)$/.exec(p);
    if (m) {
      if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
      const c = (await lireCorps(req, 65536)) || {}, id = decodeURIComponent(m[1]); // raison gardée en entier
      const appareil = String(c.appareil || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) || 'inconnu';
      const t = m[2] === 'valider'
        ? TB.changer(id, 'valider', 'atelier', 'Validé au panneau du Workshop (' + appareil + ')')
        : TB.changer(id, 'rouvrir', 'atelier', String(c.raison || '').trim() ? String(c.raison).trim() + ' (panneau du Workshop, ' + appareil + ')' : '');
      console.log('Tâche ' + t.id + ' : ' + m[2] + ' (' + appareil + ')');
      diffuser('tri', { id: t.id, action: m[2] });
      recalculer('tâche ' + m[2]).catch(() => {});
      return E(200, { ok: true, tache: t });
    }
  }
  // « ＋ Ajouter un souhait » (tiroir de la wishlist, t229e6e51d0) : seulement après ✨ Wish (geste « wish ») ou ⚡ Wish urgent (« urgent ») sur la carte ;
  // ✏️ Corriger et Pas une tâche restent dans la page et n'écrivent rien. Toujours par Genie (taches.js souhait, par = atelier), jamais ajouter.
  // Le souhait ne fait qu'écrire la base : l'horloge de Genie envoie la tâche au tic suivant.
  if (req.method === 'POST' && p === '/api/souhait') {
    if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
    const c = (await lireCorps(req, 262144)) || {};
    if (c.geste !== 'wish' && c.geste !== 'urgent') return E(400, { erreur: LT('gesteAttendu') });
    const r = TB.souhait({ livrable:c.livrable, idee: c.idee, details: c.details, de: 'steve', par: 'atelier', projet: String(c.projet || '').trim() || undefined, pour: String(c.pour || '').trim().toLowerCase() || undefined, urgent: c.geste === 'urgent' ? true : undefined });
    console.log('Souhait de Steve (' + c.geste + ') : ' + TB.phraseSouhait(r));
    diffuser('tri', { souhait: r.id, resultat: r.resultat });
    recalculer('souhait').catch(() => {});
    return E(200, { ok: true, resultat: r, phrase: TB.phraseSouhait(r) });
  }
  if (req.method === 'POST' && p === '/api/taches') {
    if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
    const c = (await lireCorps(req, 262144)) || {}; // texte long accepté : la base le garde en entier (titre court + details)
    const pour = String(c.pour || '').trim().toLowerCase();
    if (pour && !/^[a-z0-9][a-z0-9-]{0,39}$/.test(pour)) return E(400, { erreur: 'bot inconnu : ' + pour });
    if (c.urgent !== undefined && typeof c.urgent !== 'boolean') return E(400, { erreur: LT('urgentBool') });
    // Case « ⚡ Urgent » : une demande directe de Steve passe par ajouter (pas par Genie) -> priorité 1 (haute).
    const t = TB.ajouter({ livrable:c.livrable, projet: c.projet, titre: c.titre, details: c.details, demandeur: 'steve', pour: pour || undefined, source: 'atelier', priorite: c.urgent === true ? 1 : undefined });
    if (t.resultat === 'question') {
      recalculer('classement').catch(() => {});
      return E(202,{ok:true,question:t.id,phrase:TB.phraseSouhait(t)});
    }
    console.log('Demande de Steve : ' + t.id + ' -> ' + (t.role || t.palier) + ' (' + t.projet + ')' + (c.urgent === true ? ' ⚡ urgente' : ''));
    recalculer('nouvelle demande').catch(() => {});
    return E(200, { ok: true, tache: t.priorite === 1 ? Object.assign({}, t, { urgent: true }) : t });
  }
  // Cadran (scène) : écrit la variable (noyau/genie.js ecrireVitesse), sur un geste confirmé (confirme: true), depuis le réseau privé.
  // Rien d'autre : le tic suivant de l'horloge applique la vitesse. Équivaut à : node Workshop/Core/genie.js vitesse <etat> --par "Steve (cadran de l'Accueil)".
  if (req.method === 'POST' && p === '/api/rythme') {
    if (!clientPrive(req)) { req.resume(); return E(403, { erreur: LT('prive') }); }
    const c = await lireCorps(req, 1024) || {};
    if (c.confirme !== true) return E(400, { erreur: 'confirmation requise' });
    if (c.tokens !== undefined && !Array.isArray(c.tokens)) return E(400, { erreur: LT('tokensListe') });
    const r = G.ecrireVitesse(String(c.mode || ''), { par: "Steve (cadran de l'Accueil)", note: "Changé au cadran de l'Accueil", jetons: c.tokens });
    console.log('Cadran : ' + (r.inchange ? 'inchangé ' : '') + r.vitesse.mode + (r.vitesse.tokens && r.vitesse.tokens.length ? ' (jetons ' + r.vitesse.tokens.join(',') + ')' : '') + ' (' + String(c.appareil || '?').slice(0, 60) + ')');
    const B = await bureau(BOTS_DEFAUT);
    return E(200, { ok: true, inchange: !!r.inchange, rythme: B.rythme });
  }
  if (req.method === 'POST' && p.startsWith('/api/ouvrir/')) { req.resume(); return E(200, await ouvrir(p.slice(12))); }
  // Avant d'ouvrir : l'outil sera-t-il redémarré pour mise à jour ? (la page affiche alors « Mise à jour de l'outil… » ; même cache de 5 s que /api/ouvrir)
  if (req.method === 'GET' && p.startsWith('/api/fraicheur/')) { const id = p.slice(15); const f = OUTILS[id] && A_JOUR.has(id) && await ping(OUTILS[id].port) ? await fraicheur(id) : { perime: false }; return E(200, { ok: true, outil: id, perime: !!f.perime }); }
  if (req.method === 'GET' && p === '/api/jukebox') return E(200, { ok: true, chansons: chansonsValidees().map(({ abs, ...c }) => c) });
  if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/api/jukebox/audio/')) {
    const c = chansonsValidees().find(x => x.id === p.slice(19));
    if (!c) return E(404, { erreur: LT('chanson') });
    return servirPlage(req, res, c.abs, AUDIO_JUKEBOX[path.extname(c.abs).toLowerCase()]);
  }
  return E(404, { erreur: LT('introuvable') });
}

// ---------- Jukebox du bureau (passe JUKEBOX-BUREAU) : chansons validées du Jukebox, lecture seule ----------
// Validée = pièce du rayon Musique au statut « retenu », OU cible d'une demande de validation (base des tâches) fermée par « valider ».
// Seuls les fichiers de cette liste sont servis (/api/jukebox/audio/<id>, Range) ; id = empreinte du chemin.
const AUDIO_JUKEBOX = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac' };
function chansonsValidees() {
  const out = new Map(), idDe = f => require('crypto').createHash('sha1').update(f.toLowerCase()).digest('hex').slice(0, 12);
  const ajouter = (abs, titre, source) => {
    if (!abs || !AUDIO_JUKEBOX[path.extname(abs).toLowerCase()] || !fs.existsSync(abs)) return;
    const id = idDe(abs); if (!out.has(id)) out.set(id, { id, titre: titre || path.basename(abs, path.extname(abs)), fichier: '/api/jukebox/audio/' + id, source, abs });
  };
  const pieces = N.listerArticles({ rayon: 'Musique' });
  for (const a of pieces) if (a.statut === 'retenu' && a.fichier) ajouter(path.join(a.chemin, a.fichier), a.nom, 'retenu');
  let demandes = []; try { demandes = [...V.lire().demandes.values()].filter(d => d.geste && d.geste.geste === 'valider'); } catch (e) { /* registre illisible : statuts seulement */ }
  for (const d of demandes) {
    const abs = V.resoudreCible(d.cible); if (!abs) continue;
    if (AUDIO_JUKEBOX[path.extname(abs).toLowerCase()]) { ajouter(abs, d.texte, 'validation'); continue; }
    const dir = V.articleDe(abs), a = dir && pieces.find(x => path.resolve(x.chemin) === path.resolve(dir));
    if (a && a.fichier) ajouter(path.join(a.chemin, a.fichier), a.nom || d.texte, 'validation');
  }
  return [...out.values()];
}
const server = http.createServer(async (req, res) => {
  // Sonde de vie (garde-accueil.ps1) : repond seulement si la boucle d'evenements tourne. Aucun acces SQLite ni disque.
  if ((req.method === 'GET' || req.method === 'HEAD') && (req.url === '/api/sante' || req.url.startsWith('/api/sante?'))) {
    const corps = JSON.stringify({ ok: true, pid: process.pid, uptime: process.uptime() });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(corps), 'Cache-Control': 'no-store' });
    return res.end(req.method === 'HEAD' ? undefined : corps);
  }
  if (!hotePrive(req.headers.host)) { res.writeHead(403); return res.end('interdit'); }
  if (req.method !== 'GET' && req.method !== 'HEAD' && !originePrivee(req.headers.origin)) { res.writeHead(403); return res.end('interdit'); }
  ER.surveiller(req, res); // toute réponse 500 est notée (avec sa cause si on l'attrape plus bas)
  const u = new URL(req.url, 'http://127.0.0.1');
  const p = u.pathname;
  try {
    if (p === '/sources-review') return require('./sources-review.js').serve(req, res);
    // 1. Relais explicite : /outil/<id>/...
    const m = /^\/outil\/([a-z]+)(\/.*)?$/.exec(p);
    if (m && RELAIS[m[1]]) {
      if (!m[2]) { res.writeHead(302, { Location: '/outil/' + m[1] + '/' + u.search }); return res.end(); }
      return relayer(req, res, m[1], m[2] + u.search);
    }
    // 2. Chemin absolu demandé par une page d'outil relayée (Referer /outil/<id>/...).
    const viaRef = outilDuReferer(req);
    if (viaRef) {
      if (req.headers['sec-fetch-dest'] === 'document' || req.headers['sec-fetch-dest'] === 'iframe') { res.writeHead(302, { Location: '/outil/' + viaRef + p + u.search }); return res.end(); }
      return relayer(req, res, viaRef, p + u.search);
    }
    // 3. L'accueil lui-même. Langue de l'interface d'abord (/langue/langue.js, /langue/choix = /api/langue ; choix commun : noyau/langue/choix.json).
    if (LG.route(req, res, u)) return;
    if ((req.method === 'GET' || req.method === 'HEAD') && (p === '/' || p === '/index.html')) return servirAccueil(res, req.method);
    if ((req.method === 'GET' || req.method === 'HEAD') && p === '/postes.js') return servirPostes(res, req.method);
    if ((req.method === 'GET' || req.method === 'HEAD') && STATIQUES[p]) return servir(res, path.join(__dirname, STATIQUES[p][0]), STATIQUES[p][1]);
    if ((req.method === 'GET' || req.method === 'HEAD') && p === '/workshop.js') return servir(res, path.join(CH.PROGRAMME, 'Core', 'public', 'workshop.js'), 'text/javascript; charset=utf-8');
    // Pour les pages des outils montés en modules (Voice Forge, Crazy Threads, Jukebox) : leurs feuilles et scripts communs.
    if ((req.method === 'GET' || req.method === 'HEAD') && p === '/workshop.css') return servir(res, path.join(CH.PROGRAMME, 'Core', 'public', 'workshop.css'), 'text/css; charset=utf-8');
    if ((req.method === 'GET' || req.method === 'HEAD') && p === '/model-viewer.min.js') return servir(res, path.join(CH.PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'model-viewer.min.js'), 'text/javascript; charset=utf-8');
    if (req.method === 'GET' && p.startsWith('/icone/')) {
      const nom = p.slice(7);
      if (!/^[A-Za-z]+\.ico$/.test(nom)) { res.writeHead(404); return res.end(LT('introuvable')); }
      return servir(res, path.join(CH.PROGRAMME, 'icones', nom), 'image/x-icon');
    }
    // Assets du bureau (images de la disposition référencées par postes.js, musique de fond, vidéo muette pour garder l'écran allumé) : <assets>/<nom>.<png|svg|webp|jpg|mp3|mp4>, un seul niveau.
    if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/assets/')) {
      const nom = decodeURIComponent(p.slice(8)); const ext = path.extname(nom).toLowerCase();
      const types = { '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4' };
      if (!/^[\w.-]+$/.test(nom) || nom.startsWith('.') || !types[ext]) { res.writeHead(404); return res.end(LT('introuvable')); }
      return servirPlage(req, res, fichierAsset(nom), types[ext]);
    }
    // Modules : /m/<id>/ = la page ; /m/<id>/api/<sous> = son API (réseau privé, comme le reste de l'Accueil).
    { const m = /^\/m\/([a-z0-9-]+)(\/.*)?$/.exec(p), M = m && MODULES[m[1]];
      if (m && !M) { res.writeHead(404); return res.end('module inconnu'); }
      if (M) {
        const sous = m[2] || '';
        if (sous === '') { res.writeHead(301, { Location: '/m/' + m[1] + '/' + (u.search || '') }); return res.end(); }
        if (M.route) { if (await M.route(req, res, sous, u)) return; res.writeHead(404); return res.end(LT('introuvable')); } // outil existant monté tel quel (noyau.moduleOutil)
        if ((req.method === 'GET' || req.method === 'HEAD') && sous === '/') return servir(res, M === MODULES.soulforge && u.searchParams.get('atelier') !== '1' ? MODULES.chantier.page : M.page, 'text/html; charset=utf-8');
        if (sous.startsWith('/api/') && await M.api(req, res, sous.slice(5), u)) return;
        res.writeHead(404); return res.end(LT('introuvable'));
      } }
    if (VIS.route(req, res, u)) return; // visionneuse de l'arborescence (lecture seule, réseau privé)
    if (p.startsWith('/api/')) return await api(req, res, u);
    // Compatibilité avec l'ancien « The Workshop » (il servait sa page pour n'importe quel chemin) : on revient à l'accueil.
    if (req.method === 'GET' && !path.extname(p)) { res.writeHead(302, { Location: '/' }); return res.end(); }
    res.writeHead(404); res.end(LT('introuvable'));
  } catch (e) { req._cause = e; if (!res.headersSent) N.envoyer(res, e.statut || 500, { erreur: e.message }); else res.end(); }
});
ER.installer(process); // exception qui arrête le serveur : sa cause est gardée, puis arrêt comme avant (la garde relance)

// Port : WORKSHOP_PORT, sinon 48000 (le lien de l'icône de la tablette).
// Port par defaut deja pris (22 dec. 2026) : plus de glissement vers 48001/48002. Quand l'Accueil de 48000 etait gele, il ne repondait
// pas a /api/ping ; chaque lancement manuel (Ouvrir-Workshop.ps1, Lancer.bat, sans WORKSHOP_PORT) glissait alors sur 48001 puis 48002,
// et chaque doublon demarrait sa propre horloge de Genie sur la meme base. Desormais : message clair et sortie.
// Un WORKSHOP_PORT explicite garde l'ancien comportement : sortie si le port est pris.
let port = parseInt(process.env.WORKSHOP_PORT || PORT_DEFAUT, 10);
server.on('error', async (e) => {
  if (e.code !== 'EADDRINUSE') { console.error(e); ER.journaliser('serveur', null, 0, e); process.exit(1); }
  const r = await getJson('127.0.0.1', port, '/api/ping', 1500).catch(() => null);
  if (r && r.corps && r.corps.outil === 'Accueil') { console.log("L'accueil tourne déjà sur le port " + port + '.'); process.exit(0); }
  if (!process.env.WORKSHOP_PORT) { console.error('Le port ' + port + ' est deja pris par un autre programme (ou par un Accueil gele qui ne repond pas a /api/ping). Sortie sans glisser vers un autre port.'); process.exit(1); }
  port++;
  if (port > PORT_DEFAUT + 9 || process.env.WORKSHOP_PORT) { console.error('Aucun port libre pour l\'accueil.'); process.exit(1); }
  console.log('Port pris, essai sur ' + port + '…');
  server.listen(port, process.env.WORKSHOP_LOCAL_ONLY === '1' ? '127.0.0.1' : '0.0.0.0');
});

server.on('listening', () => {
  examinerConflits(O.conflits()); // conflits du scan de démarrage (déjà publiés : ignorés)
  planifierFermetureObservateur(); // l'événement « conflits » du scan est parti pendant le require : on rattrape les questions déjà orphelines
  const ip = ipLan();
  console.log(`Accueil du Workshop sur http://127.0.0.1:${port}` + (ip ? `  et  http://${ip}:${port}` : '') + '  (sans arrêt automatique)');
  if (ESSAI) console.log("Instance d'essai (ACCUEIL_ESSAI=1) : pas de publication de questions dans la liste de tâches.");
  // Horloge de Genie (Steve, 5 déc. 2026) : chaque seconde, Genie lit la vitesse et la base et donne les tâches (noyau/genie.js tic).
  // Ici parce que ce processus est gardé en vie (tâche planifiée « Workshop - Accueil »). WORKSHOP_HORLOGE=0 la coupe ; jamais en essai.
  if (!ESSAI && G.demarrerHorloge()) console.log('Horloge de Genie : un tic par seconde (WORKSHOP_HORLOGE=0 pour la couper).');
});
server.listen(port, process.env.WORKSHOP_LOCAL_ONLY === '1' ? '127.0.0.1' : '0.0.0.0');
