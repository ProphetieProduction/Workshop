// Visionneuse du Workshop (Steve, 23 nov. 2026, 11 h 51) : ouvrir n'importe quel fichier de Grok_Engine dans une page, sans programme à installer.
// Côté serveur, LECTURE SEULE : aucun fichier écrit, déplacé ou extrait sur disque. Utilisé par l'Accueil (48000) et SoulForge web (47841).
// Routes (GET) : /api/visionneuse/liste?chemin=  /info?chemin=  /fichier?chemin=  (Range)  /zip?chemin=  /zip-fichier?chemin=&entree=
//        (POST) : /api/visionneuse/explorer { chemin }  -> ouvre l'Explorateur Windows sur le fichier (rien n'est modifié)
// Page : /visionneuse/visionneuse-client.js, /visionneuse/visionneuse.css, /visionneuse/three/... (three.js r181 local), /visionneuse/model-viewer.min.js
// Sécurité : chemin relatif résolu sous Grok_Engine (ni .., ni lecteur, ni lien qui sort) ; aucun segment caché (.keys, .git, .env…) ;
// aucun fichier de clé/webhook/jeton ; aucune base (.db, .sqlite : Databases/Taches a ses propres tiroirs) ; réseau privé seulement.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
// Messages affichés (erreurs renvoyées à la page) : dans la langue de l'interface (noyau/langue, clés visionneuse.err.*).
const LT = (k, v) => require('../langue/serveur.js').t('visionneuse.err.' + k, v);

const ENGINE = path.resolve(process.env.VISIONNEUSE_RACINE || path.join(__dirname, '..', '..', '..'));
const ICI = __dirname;
const MODEL_VIEWER = path.join(require('../chemins.js').PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'model-viewer.min.js');

const TYPES = {
  '.glb': ['model/gltf-binary', 'modele'], '.gltf': ['model/gltf+json', 'modele'], '.fbx': ['application/octet-stream', 'fbx'],
  '.png': ['image/png', 'image'], '.jpg': ['image/jpeg', 'image'], '.jpeg': ['image/jpeg', 'image'], '.webp': ['image/webp', 'image'],
  '.gif': ['image/gif', 'image'], '.bmp': ['image/bmp', 'image'], '.svg': ['image/svg+xml', 'image'], '.ico': ['image/x-icon', 'image'],
  '.wav': ['audio/wav', 'son'], '.mp3': ['audio/mpeg', 'son'], '.ogg': ['audio/ogg', 'son'], '.m4a': ['audio/mp4', 'son'], '.flac': ['audio/flac', 'son'],
  '.mp4': ['video/mp4', 'video'], '.webm': ['video/webm', 'video'],
  '.zip': ['application/zip', 'zip'], '.pdf': ['application/pdf', 'autre'],
};
// Textes : toujours servis en text/plain UTF-8 (jamais exécutés par le navigateur, même un .html ou un .js).
const TEXTES = new Set(['.txt', '.md', '.json', '.csv', '.log', '.jsonl', '.ini', '.cfg', '.yml', '.yaml', '.xml', '.html', '.htm', '.css', '.js', '.mjs', '.ts',
  '.py', '.ps1', '.psm1', '.bat', '.cmd', '.vbs', '.sh', '.cs', '.cpp', '.h', '.hpp', '.c', '.uproject', '.uplugin', '.gd', '.tscn', '.tres', '.toml', '.tsv', '.srt', '.gitignore']);

function typeDe(nom) {
  const ext = path.extname(nom).toLowerCase();
  if (TEXTES.has(ext)) return { mime: 'text/plain; charset=utf-8', sorte: 'texte', ext };
  const t = TYPES[ext];
  return t ? { mime: t[0], sorte: t[1], ext } : { mime: 'application/octet-stream', sorte: 'autre', ext };
}

function erreur(statut, message) { return Object.assign(new Error(message), { statut }); }

// Noms refusés : fichiers de clés, de webhook, de jetons ; bases de données.
const NOM_SECRET = /(^|[-_.\s])(cl[eé]s?|keys?|api[-_ ]?keys?|webhooks?|tokens?|jetons?|secrets?|passwords?|mots?[-_ ]de[-_ ]passe|credentials?|identifiants?)([-_.\s]|$)/i;
const EXT_SECRETES = new Set(['.pem', '.key', '.pfx', '.p12', '.kdbx', '.ppk']);
// Le nom seul ne suffit pas (une « Clé à molette » .glb est un objet du jeu) : seulement les fichiers de configuration ou de texte.
const EXT_CONFIG = new Set(['', '.json', '.txt', '.md', '.ini', '.cfg', '.conf', '.yml', '.yaml', '.toml', '.xml', '.csv', '.env', '.dat', '.bak']);
const EXT_BASES = /\.(db|sqlite|sqlite3)(-wal|-shm|-journal)?$/i;
function segmentRefuse(seg) {
  if (!seg) return 'chemin vide';
  if (seg.startsWith('.')) return LT('cache');
  if (seg === 'node_modules') return LT('dependances');
  return '';
}
function nomRefuse(nom) {
  if (EXT_BASES.test(nom)) return LT('base');
  if (EXT_SECRETES.has(path.extname(nom).toLowerCase())) return LT('cle');
  if (EXT_CONFIG.has(path.extname(nom).toLowerCase()) && NOM_SECRET.test(path.basename(nom, path.extname(nom)))) return LT('cleWebhook');
  return '';
}
function sous(racine, abs) {
  const r = racine.toLowerCase(), a = abs.toLowerCase();
  return a === r || a.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
}
// Chemin relatif (« Assets/Tripo/x.glb ») -> { abs, rel } ; lève 403 si refusé, 404 si absent.
function resoudre(rel, opt) {
  const brut = String(rel == null ? '' : rel);
  if (brut.includes('\0')) throw erreur(403, LT('chemin'));
  const norm = brut.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  if (/^[a-z]:/i.test(norm) || norm.includes(':')) throw erreur(403, LT('relatif'));
  const segs = norm ? norm.split('/').filter(s => s !== '' && s !== '.') : [];
  if (segs.includes('..')) throw erreur(403, LT('pointpoint'));
  for (const s of segs) { const m = segmentRefuse(s); if (m) throw erreur(403, m); }
  if (segs.length && (opt && opt.fichier)) { const m = nomRefuse(segs[segs.length - 1]); if (m) throw erreur(403, m); }
  const abs = path.resolve(ENGINE, ...segs);
  if (!sous(ENGINE, abs)) throw erreur(403, LT('hors'));
  let reel;
  try { reel = fs.realpathSync.native(abs); } catch (e) { throw erreur(404, LT('introuvable')); }
  let racineReelle; try { racineReelle = fs.realpathSync.native(ENGINE); } catch (e) { racineReelle = ENGINE; }
  if (!sous(racineReelle, reel)) throw erreur(403, LT('lien'));
  const relReel = path.relative(racineReelle, reel);
  if (relReel) for (const s of relReel.split(path.sep)) { const m = segmentRefuse(s); if (m) throw erreur(403, m); }
  if (opt && opt.fichier && relReel) { const m = nomRefuse(path.basename(reel)); if (m) throw erreur(403, m); }
  return { abs: reel, rel: segs.join('/') };
}

function entree(dir, rel, d) {
  const r = rel ? rel + '/' + d.name : d.name;
  let st; try { st = fs.statSync(path.join(dir, d.name)); } catch (e) { return null; }
  const dossier = st.isDirectory();
  if (!dossier && !st.isFile()) return null;
  if (segmentRefuse(d.name) || (!dossier && nomRefuse(d.name))) return null;
  const o = { nom: d.name, chemin: r, dossier, modifie: st.mtime.toISOString() };
  if (!dossier) { const t = typeDe(d.name); o.taille = st.size; o.sorte = t.sorte; }
  return o;
}
function liste(rel) {
  const { abs, rel: r } = resoudre(rel);
  const st = fs.statSync(abs);
  if (!st.isDirectory()) throw erreur(400, LT('pasDossier'));
  const tri = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });
  const entrees = fs.readdirSync(abs, { withFileTypes: true }).map(d => entree(abs, r, d)).filter(Boolean)
    .sort((a, b) => (b.dossier - a.dossier) || tri.compare(a.nom, b.nom));
  return { ok: true, chemin: r, nom: r ? path.basename(abs) : path.basename(ENGINE), parent: r.includes('/') ? r.slice(0, r.lastIndexOf('/')) : (r ? '' : null), total: entrees.length, entrees: entrees.slice(0, 2000) };
}
function info(rel) {
  const st0 = (() => { try { return fs.statSync(resoudre(rel).abs); } catch (e) { return null; } })();
  const { abs, rel: r } = resoudre(rel, { fichier: !(st0 && st0.isDirectory()) });
  const st = fs.statSync(abs);
  const t = typeDe(abs);
  return { ok: true, chemin: r, nom: path.basename(abs), dossier: st.isDirectory(), taille: st.isDirectory() ? 0 : st.size, modifie: st.mtime.toISOString(), sorte: st.isDirectory() ? 'dossier' : t.sorte, mime: t.mime };
}

const SECU = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'" };
// Fichier en flux avec Range (les .glb maîtres font ~62 Mo : jamais lus en entier en mémoire).
function servirFlux(req, res, f, type, extra) {
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(LT('introuvable')); }
    const base = Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', 'Last-Modified': st.mtime.toUTCString() }, extra || {});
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

// ---------- .zip : lecture du répertoire central, décompression en mémoire (rien n'est extrait sur disque) ----------
function lireBloc(fd, pos, n) { const b = Buffer.alloc(n); const lu = fs.readSync(fd, b, 0, n, pos); return lu === n ? b : b.slice(0, lu); }
function repertoireZip(f) {
  const fd = fs.openSync(f, 'r');
  try {
    const taille = fs.fstatSync(fd).size;
    const n = Math.min(taille, 65557);
    const queue = lireBloc(fd, taille - n, n);
    let i = queue.length - 22;
    while (i >= 0 && queue.readUInt32LE(i) !== 0x06054b50) i--;
    if (i < 0) throw erreur(422, LT('zipIllisible'));
    let total = queue.readUInt16LE(i + 10), tailleRep = queue.readUInt32LE(i + 12), posRep = queue.readUInt32LE(i + 16);
    if (posRep === 0xffffffff || total === 0xffff) { // ZIP64
      const loc = i - 20;
      if (loc < 0 || queue.readUInt32LE(loc) !== 0x07064b50) throw erreur(422, 'zip64 illisible');
      const pos64 = Number(queue.readBigUInt64LE(loc + 8));
      const e64 = lireBloc(fd, pos64, 56);
      total = Number(e64.readBigUInt64LE(32)); tailleRep = Number(e64.readBigUInt64LE(40)); posRep = Number(e64.readBigUInt64LE(48));
    }
    if (tailleRep > 64 * 1024 * 1024) throw erreur(422, LT('zipRepGros'));
    const rep = lireBloc(fd, posRep, tailleRep);
    const entrees = []; let p = 0;
    for (let k = 0; k < total && p + 46 <= rep.length; k++) {
      if (rep.readUInt32LE(p) !== 0x02014b50) break;
      const drapeaux = rep.readUInt16LE(p + 8), methode = rep.readUInt16LE(p + 10);
      let comp = rep.readUInt32LE(p + 20), brut = rep.readUInt32LE(p + 24);
      const ln = rep.readUInt16LE(p + 28), lx = rep.readUInt16LE(p + 30), lc = rep.readUInt16LE(p + 32);
      let local = rep.readUInt32LE(p + 42);
      const nomBuf = rep.slice(p + 46, p + 46 + ln);
      const nom = (drapeaux & 0x800) ? nomBuf.toString('utf8') : nomBuf.toString('latin1');
      const extra = rep.slice(p + 46 + ln, p + 46 + ln + lx);
      for (let q = 0; q + 4 <= extra.length;) { // champ ZIP64
        const id = extra.readUInt16LE(q), sz = extra.readUInt16LE(q + 2);
        if (id === 0x0001) { let r = q + 4; if (brut === 0xffffffff) { brut = Number(extra.readBigUInt64LE(r)); r += 8; } if (comp === 0xffffffff) { comp = Number(extra.readBigUInt64LE(r)); r += 8; } if (local === 0xffffffff) { local = Number(extra.readBigUInt64LE(r)); } }
        q += 4 + sz;
      }
      const dossier = nom.endsWith('/');
      entrees.push({ nom, dossier, taille: brut, compresse: comp, methode, chiffre: !!(drapeaux & 1), local, sorte: dossier ? 'dossier' : typeDe(nom).sorte });
      p += 46 + ln + lx + lc;
    }
    return entrees;
  } finally { fs.closeSync(fd); }
}
const MAX_ENTREE = 300 * 1024 * 1024;
function lireEntreeZip(f, nomEntree) {
  const e = repertoireZip(f).find(x => x.nom === nomEntree && !x.dossier);
  if (!e) throw erreur(404, LT('entreeAbsente'));
  if (e.chiffre) throw erreur(422, LT('chiffree'));
  if (e.taille > MAX_ENTREE || e.compresse > MAX_ENTREE) throw erreur(413, LT('tropGrosse'));
  const fd = fs.openSync(f, 'r');
  try {
    const h = lireBloc(fd, e.local, 30);
    if (h.readUInt32LE(0) !== 0x04034b50) throw erreur(422, LT('zipAbime'));
    const debut = e.local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    const donnees = lireBloc(fd, debut, e.compresse);
    if (e.methode === 0) return donnees;
    if (e.methode === 8) return zlib.inflateRawSync(donnees, { maxOutputLength: MAX_ENTREE });
    throw erreur(422, LT('methode', { x: e.methode }));
  } finally { fs.closeSync(fd); }
}

function envoyerJson(res, code, o) {
  const b = Buffer.from(JSON.stringify(o), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
function clientPrive(req) {
  const a = String((req.socket && req.socket.remoteAddress) || '').replace(/^::ffff:/, '');
  if (a === '::1' || a === '127.0.0.1') return true;
  const p = a.split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return false;
  const x = +p[0], y = +p[1];
  return x === 127 || x === 10 || (x === 192 && y === 168) || (x === 172 && y >= 16 && y <= 31);
}

// Fichiers de la page (liste blanche + sous-dossier three/ sans ..).
const PAGE = { '/visionneuse/visionneuse-client.js': ['visionneuse-client.js', 'text/javascript; charset=utf-8'], '/visionneuse/visionneuse.css': ['visionneuse.css', 'text/css; charset=utf-8'] };
function servirPage(req, res, p) {
  if (PAGE[p]) return servirFlux(req, res, path.join(ICI, PAGE[p][0]), PAGE[p][1], { 'Cache-Control': 'no-store' }), true;
  if (p === '/visionneuse/model-viewer.min.js') return servirFlux(req, res, MODEL_VIEWER, 'text/javascript; charset=utf-8'), true;
  const m = /^\/visionneuse\/three\/((?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.js)$/.exec(p);
  if (m && !m[1].split('/').includes('..')) return servirFlux(req, res, path.join(ICI, 'three', ...m[1].split('/')), 'text/javascript; charset=utf-8'), true;
  return false;
}

function lireCorpsJson(req) {
  return new Promise((ok, ko) => { let t = ''; req.on('data', x => { t += x; if (t.length > 8192) { ko(erreur(413, 'corps trop gros')); req.destroy(); } });
    req.on('end', () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { ko(erreur(400, 'JSON illisible')); } }); req.on('error', ko); });
}
function montrerDansExplorateur(abs) {
  if (process.env.VISIONNEUSE_SANS_EXPLORATEUR) return { ok: true, essai: true };
  if (process.platform !== 'win32') throw erreur(501, 'Explorateur Windows seulement');
  const p = spawn('explorer.exe', ['/select,', abs], { detached: true, stdio: 'ignore', windowsHide: false });
  p.on('error', () => {}); p.unref();
  return { ok: true };
}

// route(req, res, u[, corps]) -> true si la requête est pour la visionneuse (traitée), false sinon.
// corps : déjà lu par creerServeur (POST) ; undefined : la route lit elle-même le corps (Accueil).
// ---------- Modèles (Steve, 25 nov. 2026) ----------
// Un MODÈLE = un article de Catalog/Characters (fiche.json) qui a un corps riggé (« …rig….glb »). Une seule version par modèle :
// celle de « version_retenue » dans la fiche, sinon la plus récente des Essais (vN la plus haute). Le Catalogue est la seule source
// (règle « une seule copie ») : la zone de travail Assets/Tripo n'est plus lue. Noms et dossiers bougent : tout est cherché, rien n'est fixe.
const PERSONNAGES = () => path.join(ENGINE, 'Catalog', 'Characters');
const ANIMS_UE5 = () => path.join(ENGINE, 'Catalog', 'Characters', 'Animations', 'Library');
const relDe = p => path.relative(ENGINE, p).split(path.sep).join('/');
const numVersion = s => { const m = /(^|[^a-z])v(\d+)/i.exec(String(s)); return m ? +m[2] : 0; };
function rigRetenu(dir) {
  let fiche = {}; try { fiche = JSON.parse(fs.readFileSync(path.join(dir, 'fiche.json'), 'utf8').replace(/^﻿/, '')); } catch (e) { fiche = {}; }
  const rigs = [];
  const fouiller = (abs, prof) => {
    let ents = []; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(abs, e.name);
      if (e.isDirectory()) { if (prof < 3) fouiller(p, prof + 1); }
      else if (/rig[^/\\]*\.glb$/i.test(e.name)) rigs.push(p);
    }
  };
  fouiller(dir, 0);
  if (!rigs.length) return null;
  const vr = String(fiche.version_retenue || '').trim();
  const dossierVersion = p => path.relative(dir, p).split(path.sep).slice(0, -1).join('/');
  const choix = (vr && rigs.find(p => dossierVersion(p).includes(vr))) || rigs.sort((a, b) => numVersion(dossierVersion(b)) - numVersion(dossierVersion(a)) || b.localeCompare(a))[0];
  return { chemin: relDe(choix), ue5: /rig_UE5\.glb$/i.test(choix), version: dossierVersion(choix), nom: fiche.nom || path.basename(dir) };
}
function modeles() {
  const res = [], R = PERSONNAGES();
  let groupes = []; try { groupes = fs.readdirSync(R, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { return res; }
  // Catalog/Characters/Crowd/<Humans|Races|Robots>/<article> (migration du 13 déc. 2026) : le groupe garde son nom d'avant (Humains, Races, Robots).
  const NOM_FOULE = { Humans: 'Humains', Races: 'Races', Robots: 'Robots' };
  const dossiersGroupes = Object.entries(NOM_FOULE).map(([dir, label]) => [path.join(R, 'Body', 'Base', dir), label]);
  for (const g of groupes) {
    if (g.name !== 'Crowd') { dossiersGroupes.push([path.join(R, g.name), g.name]); continue; }
    let sous = []; try { sous = fs.readdirSync(path.join(R, g.name), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { continue; }
    for (const f of sous) dossiersGroupes.push([path.join(R, g.name, f.name), NOM_FOULE[f.name] || f.name]);
  }
  for (const [gdir, gnom] of dossiersGroupes) {
    let arts = []; try { arts = fs.readdirSync(gdir, { withFileTypes: true }).filter(d => d.isDirectory()); } catch (e) { continue; }
    for (const a of arts) {
      const dir = path.join(gdir, a.name);
      if (!fs.existsSync(path.join(dir, 'fiche.json'))) continue;
      const r = rigRetenu(dir); if (!r) continue;
      res.push({ chemin: r.chemin, nom: r.nom, groupe: gnom, article: a.name, ue5: r.ue5, version: r.version });
    }
  }
  const ordre = m => /^homme.base$/i.test(m.article) ? 0 : /^femme.base$/i.test(m.article) ? 1 : 2; // les corps de base d'abord
  return res.sort((a, b) => ordre(a) - ordre(b) || a.groupe.localeCompare(b.groupe) || a.nom.localeCompare(b.nom, 'fr'));
}
// Les animations pour « Essayer » un modèle : les siennes (Catalog/Characters/Animations/Library/<source>/<Modèle>/idle|walk|run|jump.fbx),
// sinon celles de la bibliothèque commune (Quaternius UAL1, même squelette UE5). Clé = le nom du dossier de l'article du modèle.
const LOCO = { repos: ['idle', 'Idle_Loop'], marche: ['walk', 'Walk_Loop'], course: ['run', 'Jog_Fwd_Loop'], saut: ['jump', 'Jump_Start'] };
function locomotion(cheminModele) {
  // Catalog/Characters/Crowd/<groupe>/<article>/… ou Catalog/Characters/<groupe>/<article>/… (avant : Catalogue/Personnages/<groupe>/<article>)
  const segs = String(cheminModele || '').split('/'), i = segs.indexOf('Characters'), j = segs.indexOf('Personnages');
  const article = i >= 0 ? (segs[i + 1] === 'Body' && segs[i + 2] === 'Base' ? segs[i + 4] : segs[i + 1] === 'Crowd' ? segs[i + 3] : segs[i + 2]) || '' : (j >= 0 ? segs[j + 2] || '' : '');
  let index = []; try { index = JSON.parse(fs.readFileSync(path.join(ANIMS_UE5(), 'index.json'), 'utf8')).clips || []; } catch (e) { index = []; }
  const trouve = (nom, propre) => {
    const l = index.filter(c => c.clip === nom && (propre ? c.fichier.split('/').includes(article) : !/\/[^/]+\/[^/]+\.fbx$/.test('/' + c.fichier.split('/').slice(-3).join('/')) || /^Quaternius\//.test(c.fichier)));
    const c = l.find(x => fs.existsSync(path.join(ANIMS_UE5(), x.fichier))); return c ? relDe(path.join(ANIMS_UE5(), c.fichier)) : null;
  };
  const res = { article, propres: true };
  for (const [k, [propre, commun]] of Object.entries(LOCO)) { const a = article && trouve(propre, true); if (a) res[k] = a; else { res[k] = trouve(commun, false); res.propres = false; } }
  return res;
}
function route(req, res, u, corps) {
  const p = u.pathname;
  const lecture = req.method === 'GET' || req.method === 'HEAD';
  if (!p.startsWith('/visionneuse/') && !p.startsWith('/api/visionneuse/')) return false;
  if (!clientPrive(req)) { if (req.method === 'POST' && corps === undefined) req.resume(); envoyerJson(res, 403, { erreur: LT('prive') }); return true; }
  if (p.startsWith('/visionneuse/')) { if (lecture && servirPage(req, res, p)) return true; res.writeHead(404); res.end(LT('introuvable')); return true; }
  const q = k => u.searchParams.get(k);
  const faire = async () => {
    const action = p.slice('/api/visionneuse/'.length);
    if (lecture && action === 'liste') return envoyerJson(res, 200, liste(q('chemin')));
    if (lecture && action === 'info') return envoyerJson(res, 200, info(q('chemin')));
    if (lecture && action === 'modeles') return envoyerJson(res, 200, { modeles: modeles() });
    if (lecture && action === 'locomotion') return envoyerJson(res, 200, locomotion(q('modele')));
    if (lecture && action === 'fichier') {
      const { abs } = resoudre(q('chemin'), { fichier: true });
      if (fs.statSync(abs).isDirectory()) throw erreur(400, LT('estDossier'));
      return servirFlux(req, res, abs, typeDe(abs).mime, SECU);
    }
    if (lecture && action === 'zip') {
      const { abs, rel } = resoudre(q('chemin'), { fichier: true });
      if (path.extname(abs).toLowerCase() !== '.zip') throw erreur(400, LT('pasZip'));
      const entrees = repertoireZip(abs).filter(e => !e.nom.split('/').some(s => nomRefuse(s) && !e.dossier));
      return envoyerJson(res, 200, { ok: true, chemin: rel, nom: path.basename(abs), total: entrees.length, entrees: entrees.slice(0, 5000).map(e => ({ nom: e.nom, dossier: e.dossier, taille: e.taille, compresse: e.compresse, sorte: e.sorte })) });
    }
    if (lecture && action === 'zip-fichier') {
      const { abs } = resoudre(q('chemin'), { fichier: true });
      if (path.extname(abs).toLowerCase() !== '.zip') throw erreur(400, LT('pasZip'));
      const nomE = String(q('entree') || '');
      if (nomRefuse(path.posix.basename(nomE))) throw erreur(403, nomRefuse(path.posix.basename(nomE)));
      const buf = lireEntreeZip(abs, nomE);
      res.writeHead(200, Object.assign({ 'Content-Type': typeDe(nomE).mime, 'Content-Length': buf.length, 'Cache-Control': 'no-cache' }, SECU));
      return req.method === 'HEAD' ? res.end() : res.end(buf);
    }
    if (req.method === 'POST' && action === 'explorer') {
      const c = corps === undefined ? await lireCorpsJson(req) : (corps || {});
      const { abs } = resoudre(c.chemin, {});
      return envoyerJson(res, 200, montrerDansExplorateur(abs));
    }
    if (req.method === 'POST' && corps === undefined) req.resume();
    throw erreur(lecture || req.method === 'POST' ? 404 : 405, 'route inconnue');
  };
  faire().catch(e => { if (!res.headersSent) envoyerJson(res, e.statut || 500, { erreur: e.message }); else res.end(); });
  return true;
}

module.exports = { route, modeles, rigRetenu, locomotion, resoudre, liste, info, typeDe, repertoireZip, lireEntreeZip, nomRefuse, ENGINE };