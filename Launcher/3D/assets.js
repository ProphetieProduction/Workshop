'use strict';
const fs=require('node:fs'),path=require('node:path');
const layout=require('../layout');
const ENGINE=path.resolve(process.env.GROK_ASSET_ROOT||path.join(__dirname,'../..'));
const LT=()=> 'Asset unavailable';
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
const PERSONNAGES = () => process.env.GROK_ASSET_ROOT && !process.env.GROK_CATALOGUE && !process.env.GROK_DONNEES
  ? path.join(require('../Storage/studio').emplacement('Catalog', ENGINE), 'Characters') : require(layout.workshop('Core/catalogue')).cheminRayon('Personnages');
const ANIMS_UE5 = () => path.join(PERSONNAGES(), 'Animations', 'Library');
const groupesCorps = Object.freeze({ Humans: 'Humains', Races: 'Races', Robots: 'Robots' });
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
  const dossiersGroupes = Object.entries(groupesCorps).map(([dir, label]) => [path.join(R, 'Body', 'Base', dir), label]);
  for (const g of groupes) {
    if (g.name !== 'Crowd') { dossiersGroupes.push([path.join(R, g.name), g.name]); continue; }
    let sous = []; try { sous = fs.readdirSync(path.join(R, g.name), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')); } catch (e) { continue; }
    for (const f of sous) dossiersGroupes.push([path.join(R, g.name, f.name), groupesCorps[f.name] || f.name]);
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
// Only the libraries and media required by installed modules. No directory,
// archive, arbitrary document or desktop operations.
function route(req,res,url){
  const p=url.pathname;
  if(!p.startsWith('/grok-3d/')||!['GET','HEAD'].includes(req.method))return false;
  if(!clientPrive(req)){envoyerJson(res,403,{error:'Local studio only'});return true;}
  const key=p.slice('/grok-3d/'.length);
  if(key==='rig.js'||/^three\/(?:[\w-]+\/)+[\w.-]+\.js$/.test(key)){
    servirFlux(req,res,path.join(__dirname,key),'text/javascript; charset=utf-8');return true;
  }
  try{
    if(key==='locomotion'){envoyerJson(res,200,locomotion(url.searchParams.get('modele')));return true;}
    if(key==='modeles'){envoyerJson(res,200,{modeles:modeles()});return true;}
    if(key!=='fichier')return false;
    const name=url.searchParams.get('chemin')||'';
    if(!/\.(glb|gltf|fbx|png|webp|jpe?g|gif|bmp|wav|mp3|m4a|ogg|flac|webm|mp4)$/i.test(name)&&
       !/^Tools\/PerfectMotion\/jeu\/[\w.-]+\.(?:js|mjs|css)$/.test(name))return false;
    const {abs}=resoudre(name,{fichier:true});
    servirFlux(req,res,abs,typeDe(abs).mime,SECU);
  }catch(err){envoyerJson(res,err.statut||404,{error:'Asset unavailable'});}
  return true;
}
module.exports={ENGINE,modeles,groupesCorps,rigRetenu,route};
