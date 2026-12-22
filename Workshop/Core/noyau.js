// Le Workshop : noyau commun des outils (zéro dépendance, Node.js seul).
// Un outil = un dossier avec serveur.js + index.html + Lancer.bat, qui appelle creerServeur().
// Les données du Workshop sont un dossier (Databases/Taches) ; tous les outils y lisent et écrivent.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
// Messages renvoyés aux pages (erreurs affichées, titre de la fenêtre Choisir un dossier) : langue de l'interface (noyau/langue, clés serveur.*).
const LT = (k, v) => require('./langue/serveur.js').t('serveur.' + k, v);

const ENGINE = require('./chemins.js').ENGINE;
const PUBLIC = path.join(__dirname, 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.fbx': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
};
const EXT_FICHIERS = new Set(Object.keys(MIME).filter(e => !['.html', '.css', '.js'].includes(e)));

// ---------- Données du Workshop (espace de travail) ----------
function dossierDonnees() {
  return require('./chemins.js').donnees();
}
// Le Catalogue : une racine pour tous les outils (noyau/catalogue.js ; Grok_Engine/Catalog, ou <GROK_DONNEES>/catalogue pour un essai).
const CAT = require('./catalogue.js');
function dossierCatalogue() { return CAT.racine(); }

function slug(s) {
  const t = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return t.slice(0, 60) || 'sans-nom';
}
function lireJson(f) {
  let t = fs.readFileSync(f, 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  return JSON.parse(t);
}
function ecrireJson(f, o) { fs.writeFileSync(f, JSON.stringify(o, null, 1), 'utf8'); }

function assurerEspace() {
  const b = dossierDonnees();
  fs.mkdirSync(path.join(b, 'catalogue'), { recursive: true });
  const f = path.join(b, 'atelier.json');
  if (!fs.existsSync(f)) {
    ecrireJson(f, { nom: path.basename(b), format: 1, cree: new Date().toISOString().slice(0, 10), langue: 'fr', note: 'Données du Workshop (espace de travail).' });
  }
  return b;
}

function sousLeCatalogue(p) {
  const rel = path.relative(dossierCatalogue(), path.resolve(String(p || '')));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
function sousLesDonnees(p) {
  const rel = path.relative(dossierDonnees(), path.resolve(String(p || '')));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Un article = un dossier du Catalogue avec fiche.json, rangé selon son rayon (noyau/catalogue.js : RAYONS, ex. Voix -> Characters/Voices).
function listerArticles(filtre) { return CAT.listerArticles(filtre); }
// Crée un article ; ne remplace jamais un article existant (ajoute -2, -3…)
function creerArticle(opt) { assurerEspace(); return CAT.creerArticle(opt); }

function majFiche(dir, fn) {
  if (!sousLeCatalogue(dir)) throw new Error(LT('horsCatalogue'));
  const f = CAT.fichePath(dir);
  const o = CAT.lireFiche(f);
  const r = fn(o) || o;
  CAT.ecrireFiche(f, r);
  return r;
}
// Écrit un fichier (base64) dans <article>/<sous>/ ; nom assaini ; ne remplace pas
function ecrireFichierArticle(dir, sous, nomFichier, base64) {
  if (!sousLeCatalogue(dir)) throw new Error(LT('horsCatalogue'));
  const ext = path.extname(String(nomFichier)).toLowerCase();
  if (!EXT_FICHIERS.has(ext)) throw new Error(LT('typeRefuse', { x: ext }));
  const cible = path.join(dir, slug(sous || 'Essais'));
  fs.mkdirSync(cible, { recursive: true });
  const base = slug(path.basename(nomFichier, ext));
  let f = path.join(cible, base + ext), n = 2;
  while (fs.existsSync(f)) f = path.join(cible, base + '-' + (n++) + ext);
  fs.writeFileSync(f, Buffer.from(String(base64), 'base64'));
  return f;
}

// Journal du Workshop
function journal(outil, action, detail) {
  try {
    assurerEspace();
    fs.appendFileSync(path.join(dossierDonnees(), 'journal.txt'), `${new Date().toISOString()}\t${outil}\t${action}\t${detail || ''}\n`, 'utf8');
  } catch (e) { /* ignore */ }
}

// Inventaire des perks : classeur.db (noyau/ressources.js, table ressources) ; Databases/Taches/INVENTAIRE-PERKS.json n'est plus qu'un export.
function lirePerks() { return require('./ressources.js').perks(); }

// ---------- Kit d'interface : routes et aides serveur (additif) ----------
const STATUTS_FICHE = require('./etats.js').FICHE.codes; // a-valider, retenu, a-corriger, elimine (noyau/etats.js : n'importe lequel vers n'importe lequel, Steve)
const listeTxt = v => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => String(x).trim()).filter(Boolean)
  .filter((x, i, a) => a.findIndex(y => y.toLowerCase() === x.toLowerCase()) === i);
function fichierAnnulations() { return path.join(dossierDonnees(), 'annulations.json'); }
function lireAnnulations() { try { const j = lireJson(fichierAnnulations()); return Array.isArray(j) ? j : []; } catch (e) { return []; } }
// Pile d'annulation persistée sur disque (donnees/annulations.json). Garde les 200 derniers gestes.
function empiler(outil, libelle, dir, avant) {
  assurerEspace();
  const pile = lireAnnulations();
  pile.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: new Date().toISOString(), outil: String(outil), libelle: String(libelle || ''), chemin: dir, avant });
  ecrireJson(fichierAnnulations(), pile.slice(-200));
}
// Comme majFiche, mais enregistre l'état d'avant pour pouvoir annuler.
function majFicheAnnulable(outil, libelle, dir, fn) {
  if (!sousLeCatalogue(dir)) throw new Error(LT('horsCatalogue'));
  const avant = CAT.lireFiche(CAT.fichePath(dir));
  const r = majFiche(dir, fn);
  empiler(outil, libelle, dir, avant);
  return r;
}
// Annule le dernier geste de l'outil (null s'il n'y en a pas). Ne supprime aucun fichier.
function annulerDernier(outil) {
  const pile = lireAnnulations();
  let i = -1; for (let k = pile.length - 1; k >= 0; k--) if (pile[k].outil === outil) { i = k; break; }
  if (i < 0) return null;
  const e = pile.splice(i, 1)[0];
  if (sousLeCatalogue(e.chemin) && fs.existsSync(CAT.fichePath(e.chemin))) CAT.ecrireFiche(CAT.fichePath(e.chemin), e.avant);
  ecrireJson(fichierAnnulations(), pile);
  return { libelle: e.libelle, chemin: e.chemin, restant: pile.filter(x => x.outil === outil).length };
}
function normStats(o) {
  const r = {};
  for (const k of Object.keys(o || {})) {
    const nom = String(k).trim().slice(0, 40); if (!nom) continue;
    const v = o[k]; if (v === '' || v === null || v === undefined) continue; // une stat sans valeur n'est pas gardée
    const n = Number(v); r[nom] = (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !isNaN(n))) ? n : String(v).slice(0, 80);
  }
  return r;
}
// Stats, contextes, contextes interdits, tags d'un article (avec annulation)
function majStatsFiche(outil, dir, c) {
  return majFicheAnnulable(outil, 'stats et contextes', dir, o => {
    if (c.stats !== undefined) o.stats = normStats(c.stats);
    if (c.contextes !== undefined) o.contextes = listeTxt(c.contextes);
    if (c.contextes_interdits !== undefined) o.contextes_interdits = listeTxt(c.contextes_interdits);
    if (c.tags !== undefined) o.tags = listeTxt(c.tags);
    (o.historique = o.historique || []).push({ date: new Date().toISOString().slice(0, 10), action: 'stats-contextes' });
  });
}
// Suggestions agrégées du catalogue (pour les pastilles) : valeurs les plus fréquentes
function suggestions(type) {
  const cmp = {}; const add = (cle, v) => { cmp[cle] = cmp[cle] || {}; const k = String(v).trim(); if (k) cmp[cle][k] = (cmp[cle][k] || 0) + 1; };
  for (const a of listerArticles(type ? { type } : {})) {
    (a.tags || []).forEach(v => add('tags', v)); (a.contextes || []).forEach(v => add('contextes', v));
    (a.contextes_interdits || []).forEach(v => add('contextes_interdits', v)); Object.keys(a.stats || {}).forEach(v => add('cles_stats', v));
  }
  const out = {}; for (const k of ['tags', 'contextes', 'contextes_interdits', 'cles_stats']) out[k] = Object.keys(cmp[k] || {}).sort((a, b) => cmp[k][b] - cmp[k][a] || a.localeCompare(b)).slice(0, 40);
  return out;
}
// Fenêtre « choisir un dossier » de l'explorateur Windows (même mécanique que le Catalogue)
function choisirDossier(titre, cb) {
  if (process.env.WORKSHOP_CHOISIR_FAUX !== undefined) return cb(null, process.env.WORKSHOP_CHOISIR_FAUX); // tests : aucune fenêtre
  const script = "Add-Type -AssemblyName System.Windows.Forms; " +
    "$f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = $env:WORKSHOP_TITRE; $f.ShowNewFolderButton = $true; " +
    "$o = New-Object System.Windows.Forms.Form; $o.TopMost = $true; $o.StartPosition = 'CenterScreen'; $o.Size = New-Object System.Drawing.Size(1,1); $o.ShowInTaskbar = $false; $o.Opacity = 0; $o.Show(); " +
    "$r = $f.ShowDialog($o); $o.Dispose(); if ($r -eq 'OK') { [Console]::Out.Write($f.SelectedPath) }";
  require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: Object.assign({}, process.env, { WORKSHOP_TITRE: String(titre || LT('choisirDossier')).slice(0, 120) }), timeout: 600000, maxBuffer: 1 << 20 },
    (e, so) => cb(e, String(so || '').trim()));
}
// Routes /api/noyau/* ; retourne true si traité
function routesKit(req, res, u, c, opt) {
  opt = opt || {};
  const p = u.pathname;
  const nom = x => String(x || 'outil').slice(0, 40);
  if (req.method === 'GET') {
    if (p === '/api/noyau/suggestions') { envoyer(res, 200, suggestions(u.searchParams.get('type') || '')); return true; }
    if (p === '/api/noyau/annuler') {
      const o = nom(u.searchParams.get('outil')); const l = lireAnnulations().filter(x => x.outil === o);
      envoyer(res, 200, { restant: l.length, dernier: l.length ? l[l.length - 1].libelle : null }); return true;
    }
    return false;
  }
  if (p === '/api/noyau/choisir-dossier') { // le Workshop (reseau) n'ouvre pas l'explorateur, même appelé depuis cette machine
    if (opt.reseau) { envoyer(res, 403, { erreur: LT('pasExplorateur') }); return true; }
    choisirDossier(c.titre, (e, chemin) => {
      if (e) return envoyer(res, 500, { erreur: 'explorateur impossible : ' + e.message });
      envoyer(res, 200, chemin ? { chemin } : { annule: true });
    });
    return true;
  }
  if (p === '/api/noyau/dossier-existe') { // le Workshop (reseau) ne dit pas si un dossier existe
    if (opt.reseau) { envoyer(res, 403, { erreur: LT('pasSonde') }); return true; }
    let ok = false; try { ok = fs.statSync(String(c.chemin || '')).isDirectory(); } catch (e) { /* non */ } envoyer(res, 200, { ok }); return true;
  }
  if (p === '/api/noyau/annuler') {
    const r = annulerDernier(nom(c.outil));
    if (!r) { envoyer(res, 200, { rien: true }); return true; }
    journal(nom(c.outil), 'annuler', r.libelle); envoyer(res, 200, Object.assign({ ok: true }, r)); return true;
  }
  if (p === '/api/noyau/stats') {
    if (!sousLeCatalogue(c.chemin)) { envoyer(res, 400, { erreur: LT('articleHors') }); return true; }
    const f = majStatsFiche(nom(c.outil), c.chemin, c);
    envoyer(res, 200, { ok: true, stats: f.stats || {}, contextes: f.contextes || [], contextes_interdits: f.contextes_interdits || [], tags: f.tags || [] }); return true;
  }
  if (p === '/api/noyau/statut') { // changer le statut ; « à corriger » exige une note ; rien n'est supprimé
    if (!sousLeCatalogue(c.chemin)) { envoyer(res, 400, { erreur: LT('articleHors') }); return true; }
    if (!STATUTS_FICHE.includes(c.statut)) { envoyer(res, 400, { erreur: 'statut invalide' }); return true; }
    const note = String(c.note || '').trim();
    if (c.statut === 'a-corriger' && !note) { envoyer(res, 400, { erreur: LT('noteACorriger') }); return true; }
    // « à corriger » : d'abord un souhait de Steve (par le Workshop) dans la base, via Genie, pour le bot de l'outil s'il est connu
    // (validation.js RESPONSABLES ; sinon Genie trouve la tâche ou demande). Base en panne : 503, la fiche n'est pas touchée.
    // Depuis le 23 nov. 2026 (Steve) : « à corriger » est une TÂCHE liée à l'objet (noyau/objets.js), jamais écrite dans la fiche.
    let base = null;
    if (c.statut === 'a-corriger') {
      try { base = require('./objets.js').correctif({ outil: nom(c.outil), nom: path.basename(String(c.chemin)), cible: c.chemin, note }); }
      catch (e) { envoyer(res, e.statut || 503, { erreur: e.message }); return true; }
      journal(nom(c.outil), 'correctif', c.chemin + ' -> ' + base.phrase);
      envoyer(res, 200, { ok: true, fiche: CAT.lireFiche(CAT.fichePath(path.resolve(String(c.chemin)))), base: { resultat: base.resultat, id: base.id, tache: base.tache, phrase: base.phrase } }); return true;
    }
    const O = require('./objets.js');
    if (Object.keys(O.correctifs(c.chemin)).length) { envoyer(res,409,{erreur:'En traitement dans le Workshop'}); return true; }
    const f = majFicheAnnulable(nom(c.outil), 'statut ' + c.statut, c.chemin, o => {
      o.statut = c.statut;
      const d = new Date().toISOString().slice(0, 10);
      if (c.statut === 'a-corriger') o.corrections = (o.corrections || []).concat([{ date: d, note }]);
      (o.historique = o.historique || []).push({ date: d, action: c.statut, note: note || undefined });
    });
    journal(nom(c.outil), c.statut, c.chemin + (base ? ' -> ' + base.phrase : '')); envoyer(res, 200, Object.assign({ ok: true, fiche: f }, base ? { base: { resultat: base.resultat, id: base.id, phrase: base.phrase } } : {})); return true;
  }
  return false;
}

// ---------- Serveur ----------
function envoyer(res, code, obj) {
  const b = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store' });
  res.end(b);
}
function servirFichier(req, res, file, type) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end(LT('introuvable')); }
    const size = st.size; const range = req.headers.range;
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        const start = m[1] === '' ? size - parseInt(m[2], 10) : parseInt(m[1], 10);
        let end = m[1] === '' || m[2] === '' ? size - 1 : parseInt(m[2], 10);
        if (end >= size) end = size - 1;
        if (isNaN(start) || start < 0 || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
        res.writeHead(206, Object.assign({ 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 }, base));
        return fs.createReadStream(file, { start, end }).pipe(res);
      }
    }
    res.writeHead(200, Object.assign({ 'Content-Length': size }, base));
    fs.createReadStream(file).pipe(res);
  });
}

// IPv4 privée : 10/8, 192.168/16, 172.16–31/12. Chaque octet est 0–255.
function ipv4Privee(ip) {
  const p = String(ip || '').split('.');
  if (p.length !== 4 || p.some(x => !/^\d{1,3}$/.test(x) || +x > 255)) return false;
  const a = +p[0], b = +p[1];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}
// localhost, 127.0.0.1, ou (si reseau) une IPv4 privée, avec ou sans port.
function hotePrive(h) {
  const s = String(h || '');
  if (/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(s)) return true;
  const i = s.lastIndexOf(':');
  if (i < 0) return ipv4Privee(s);
  if (!/^\d+$/.test(s.slice(i + 1))) return false;
  return ipv4Privee(s.slice(0, i));
}
function originePrivee(o) {
  if (!o) return true;
  const m = /^http:\/\/([^/]+)$/.exec(o);
  return !!(m && hotePrive(m[1]));
}
function ipLan() {
  const nets = os.networkInterfaces();
  const prendre = (filtre) => {
    const cand = [];
    for (const nom of Object.keys(nets)) {
      if (filtre && /virtual|vethernet|vbox|docker|wsl|hyper-v|loopback|bluetooth/i.test(nom)) continue;
      for (const inf of nets[nom] || []) {
        if (!(inf.family === 'IPv4' || inf.family === 4) || inf.internal) continue;
        if (ipv4Privee(inf.address)) cand.push(inf.address);
      }
    }
    return cand.find(a => a.startsWith('192.168.')) || cand.find(a => a.startsWith('10.')) || cand[0] || '';
  };
  return prendre(true) || prendre(false);
}

// opt : { nom, port, dossierOutil, limiteCorps (octets, défaut 40 Mo), reseau (écoute LAN, défaut false), api(req,res,u,corps) -> true si traité }
function creerServeur(opt) {
  const reseau = opt.reseau === true;
  const HOST = reseau ? '0.0.0.0' : '127.0.0.1';
  const PORT = parseInt(process.env.WORKSHOP_PORT || opt.port, 10);
  const limite = opt.limiteCorps || 40 * 1024 * 1024;
  let lastPing = Date.now(), seenPing = false; const started = Date.now();
  assurerEspace();

  const server = http.createServer((req, res) => {
    const host = req.headers.host || '';
    const hostOk = reseau ? hotePrive(host) : /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
    if (!hostOk) { res.writeHead(403); return res.end('interdit'); }
    if (req.method === 'POST') {
      const o = req.headers.origin;
      const origOk = reseau ? originePrivee(o) : (!o || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o));
      if (!origOk) { res.writeHead(403); return res.end('interdit'); }
    }
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    if (require('./langue/serveur.js').route(req, res, u)) return; // langue de l'interface : /langue/langue.js, /langue/choix (choix commun à tous les ports)

    // Visionneuse (lecture seule, three.js local, fichiers de Grok_Engine, animations d'un modèle) : comme dans le Workshop (accueil/serveur.js)
    if ((req.method === 'GET' || req.method === 'HEAD') && (p.startsWith('/visionneuse/') || p.startsWith('/api/visionneuse/')) && require('./visionneuse/visionneuse.js').route(req, res, u)) return;
    if (req.method === 'GET') {
      if (p === '/' || p === '/index.html') return servirFichier(req, res, path.join(opt.dossierOutil, 'index.html'), MIME['.html']);
      if (p === '/workshop.css') return servirFichier(req, res, path.join(PUBLIC, 'workshop.css'), MIME['.css']);
      if (p === '/workshop.js') return servirFichier(req, res, path.join(PUBLIC, 'workshop.js'), MIME['.js']);
      if (p === '/model-viewer.min.js') {
        const mv = path.join(require('./chemins.js').PROGRAMME, '..', 'Tools', 'Catalogue', 'TriCatalogue', 'model-viewer.min.js');
        return servirFichier(req, res, mv, MIME['.js']);
      }
      if (p.startsWith('/icone/')) { // icônes des outils (Outils/Workshop/icones/<Nom>.ico)
        const nom = p.slice(7);
        if (!/^[A-Za-z]+\.ico$/.test(nom)) { res.writeHead(404); return res.end(LT('introuvable')); }
        return servirFichier(req, res, path.join(require('./chemins.js').PROGRAMME, 'icones', nom), 'image/x-icon');
      }
      if (p === '/api/ping') { lastPing = Date.now(); seenPing = true; return envoyer(res, 200, { ok: true }); }
      if (p.startsWith('/api/noyau/') && routesKit(req, res, u, null, opt)) return;
      if (p === '/api/espace') return envoyer(res, 200, { outil: opt.nom, donnees: dossierDonnees(), catalogue: dossierCatalogue(), sansArret: opt.sansArret === true });
      if (p === '/api/perks') return envoyer(res, 200, lirePerks());
      if (p === '/fichier') { // fichier des données du Workshop (modèle, image, son)
        const f = u.searchParams.get('chemin') || '';
        if (f.split(/[\\/]/).includes('..') || !(sousLesDonnees(f) || sousLeCatalogue(f)) || !EXT_FICHIERS.has(path.extname(f).toLowerCase())) { res.writeHead(403); return res.end(LT('refuse')); }
        return servirFichier(req, res, path.resolve(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
      }
      if (opt.api && opt.api(req, res, u, null)) return;
      res.writeHead(404); return res.end(LT('introuvable'));
    }
    if (req.method === 'POST') {
      if (p === '/api/quitter') { // un outil sansArret reste allumé : un appareil du réseau ne l'éteint pas
        if (opt.sansArret) { req.resume(); return envoyer(res, 403, { erreur: LT('resteAllume') }); }
        envoyer(res, 200, { ok: true }); setTimeout(() => process.exit(0), 200); return;
      }
      let s = ''; let trop = false;
      req.on('data', c => { s += c; if (s.length > limite) { trop = true; req.destroy(); } });
      req.on('end', () => {
        if (trop) return;
        let corps; try { corps = JSON.parse(s || '{}'); } catch (e) { return envoyer(res, 400, { erreur: 'corps invalide' }); }
        try {
          if (p.startsWith('/api/noyau/') && routesKit(req, res, u, corps, opt)) return;
          if (opt.api && opt.api(req, res, u, corps)) return;
        } catch (e) { return envoyer(res, e.statut || 500, { erreur: e.message }); }
        res.writeHead(404); res.end(LT('introuvable'));
      });
      return;
    }
    res.writeHead(405); res.end();
  });

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') { console.log('Le serveur tourne déjà sur le port ' + PORT + '.'); process.exit(0); }
    console.error(e); process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    let ligne = `${opt.nom} sur http://127.0.0.1:${PORT}`;
    if (reseau) { const ip = ipLan(); if (ip) ligne += `  et  http://${ip}:${PORT}`; }
    console.log(`${ligne}  (données : ${dossierDonnees()})`);
  });
  if (!process.env.WORKSHOP_NOIDLE && !opt.sansArret) { // sansArret : outil qui doit rester ouvert, même sans page
    setInterval(() => {
      const now = Date.now();
      const idle = seenPing ? now - lastPing > 120000 : now - started > 90000;
      if (idle) { console.log('Plus aucune page ouverte : arrêt.'); process.exit(0); }
    }, 3000);
  }
  return server;
}

// ---------- Un outil existant, monté comme MODULE du serveur du Workshop (ARCHITECTURE.md étape 3, Steve 26 nov. 2026) ----------
// moduleOutil({ id, nom, dossierOutil, api, limiteCorps }) -> { id, nom, route(req, res, sous, u) } : les MÊMES routes que creerServeur,
// sous /m/<id>/ (sans port, sans processus, sans relais). La page de l'outil reçoit une ligne qui fait passer ses appels « /api/… » et
// « /fichier » par son module ; le reste de ses chemins (/workshop.js, /workshop.css, /model-viewer.min.js, /icone/…) est servi tel quel.
function moduleOutil(opt) {
  const B = '/m/' + opt.id, limite = opt.limiteCorps || 40 * 1024 * 1024;
  const RENVOI = '<script>(function(){var B=' + JSON.stringify(B) + ',f=window.fetch;window.WORKSHOP_MODULE=B;' +
    'window.fetch=function(u,o){if(typeof u==="string"&&(u.indexOf("/api/")===0||u.indexOf("/fichier")===0)&&u.indexOf("/api/visionneuse/")!==0)u=B+u;return f.call(this,u,o)};' +
    'var es=window.EventSource;if(es)window.EventSource=function(u,o){if(typeof u==="string"&&u.indexOf("/api/")===0)u=B+u;return new es(u,o)};})();</script>';
  function page(res) {
    let h; try { h = fs.readFileSync(path.join(opt.dossierOutil, 'index.html'), 'utf8'); } catch (e) { res.writeHead(404); return res.end(LT('pageIntrouvable')); }
    h = h.replace(/<head[^>]*>/i, m => m + RENVOI)
      .replace(/(src|href)="\/fichier\?/g, '$1="' + B + '/fichier?'); // liens de fichiers écrits en dur dans la page
    const b = Buffer.from(h, 'utf8');
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': b.length, 'Cache-Control': 'no-store' }); res.end(b);
  }
  async function route(req, res, sous, uAcc) {
    const p = sous === '' || sous === '/' ? '/' : sous, u = new URL(p + (uAcc ? uAcc.search : ''), 'http://127.0.0.1');
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (p === '/' || p === '/index.html') { page(res); return true; }
      if (p === '/api/ping' || p === '/api/quitter') { envoyer(res, 200, { ok: true, module: true }); return true; } // un module ne s'arrête pas
      if (p.startsWith('/api/noyau/') && routesKit(req, res, u, null, opt)) return true;
      if (p === '/api/espace') { envoyer(res, 200, { outil: opt.nom, donnees: dossierDonnees(), catalogue: dossierCatalogue(), sansArret: true, module: true }); return true; }
      if (p === '/api/perks') { envoyer(res, 200, lirePerks()); return true; }
      if (p === '/fichier') {
        const f = u.searchParams.get('chemin') || '';
        if (f.split(/[\\/]/).includes('..') || !(sousLesDonnees(f) || sousLeCatalogue(f)) || !EXT_FICHIERS.has(path.extname(f).toLowerCase())) { res.writeHead(403); res.end(LT('refuse')); return true; }
        servirFichier(req, res, path.resolve(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream'); return true;
      }
      if (opt.api && opt.api(req, res, u, null)) return true;
      return false;
    }
    if (req.method !== 'POST') return false;
    if (p === '/api/quitter') { req.resume(); envoyer(res, 200, { ok: true, module: true }); return true; }
    const corps = await new Promise(ok => { let s = '', trop = false; req.on('data', c => { s += c; if (s.length > limite) { trop = true; req.destroy(); } }); req.on('end', () => ok(trop ? undefined : s)); req.on('error', () => ok(undefined)); });
    if (corps === undefined) { envoyer(res, 413, { erreur: 'corps trop gros' }); return true; }
    let c; try { c = JSON.parse(corps || '{}'); } catch (e) { envoyer(res, 400, { erreur: 'corps invalide' }); return true; }
    try {
      if (p.startsWith('/api/noyau/') && routesKit(req, res, u, c, opt)) return true;
      if (opt.api && opt.api(req, res, u, c)) return true;
    } catch (e) { envoyer(res, e.statut || 500, { erreur: e.message }); return true; }
    return false;
  }
  return { id: opt.id, nom: opt.nom, route };
}

module.exports = { ENGINE, dossierDonnees, dossierCatalogue, assurerEspace, slug, lireJson, ecrireJson, listerArticles, creerArticle,
  majFiche, ecrireFichierArticle, journal, lirePerks, envoyer, creerServeur, moduleOutil, sousLeCatalogue, sousLesDonnees,
  empiler, majFicheAnnulable, annulerDernier, majStatsFiche, suggestions, normStats, choisirDossier, servirFichier };
