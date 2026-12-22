// Lot 5a. Page, commande et tri passent par les mêmes fonctions.
// Copie temporaire : <tmp>/lot5a-*/catalogue. Les trois articles réels ne sont copiés que par leur fiche
// et folder.jpg (les maillages ne sont pas lus). CT_SANS_SEGFORMER=1 : repli par régions de couleur.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const ENGINE = path.resolve(__dirname, '..', '..', '..');
const PY = process.env.CT_PYTHON || 'C:\\Program Files\\Epic Games\\UE_5.9\\Engine\\Binaries\\ThirdParty\\Python3\\Win64\\python.exe';
const CLI = path.join(__dirname, 'crazythreads.py');
const PHOTO = path.join(__dirname, 'essai-lot5a', 'tshirt_boxer_reference.jpg');
const GARDE = path.join(ENGINE, 'Catalog', 'Characters', 'Wardrobe');
const ARTICLES = ['blouson_cuir_noir_use', 'blouson_cuir_noir_long', 'tshirt_noir_use'];
const EMP = path.join(os.tmpdir(), 'lot5a-empreintes');
const TRACE = path.join(os.tmpdir(), 'lot5a-trace-' + process.pid + '.txt');
const PERMIS_GARDE = new Set(['verifier_vetement.py', 'standard-garde-robe.md', 'readme.md', 'methode-garde-robe.md']);

let nOk = 0;
const cas = (m) => { nOk++; console.log('ok   ' + m); };
const dodo = (ms) => new Promise((r) => setTimeout(r, ms));
const depots = [];

function ramLibreGo() {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', '[math]::Round((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB, 2)'], { encoding: 'utf8' });
  return parseFloat(String(r.stdout).trim());
}
function portLibre() {
  return new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
}
function depot() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lot5a-'));
  const cat = path.join(base, 'catalogue');
  fs.mkdirSync(path.join(cat, 'Characters', 'Wardrobe'), { recursive: true });
  fs.copyFileSync(path.join(GARDE, 'README.md'), path.join(cat, 'Characters', 'Wardrobe', 'README.md'));
  fs.copyFileSync(path.join(GARDE, 'vetements.json'), path.join(cat, 'Characters', 'Wardrobe', 'vetements.json'));
  for (const id of ARTICLES) {
    const src = path.join(GARDE, 'Garments', id);
    const dst = path.join(cat, 'Characters', 'Wardrobe', 'Garments', id);
    fs.mkdirSync(dst, { recursive: true });
    fs.copyFileSync(path.join(src, 'fiche.json'), path.join(dst, 'fiche.json'));
    const jpg = path.join(src, 'folder.jpg');
    if (fs.existsSync(jpg)) fs.copyFileSync(jpg, path.join(dst, 'folder.jpg'));
  }
  fs.mkdirSync(path.join(cat, 'essai-lot5a'), { recursive: true });
  fs.copyFileSync(PHOTO, path.join(cat, 'essai-lot5a', 'tshirt_boxer_reference.jpg'));
  const d = { base, cat };
  depots.push(d);
  return d;
}
function envDe(cat, extra) {
  return Object.assign({}, process.env, {
    GROK_CATALOGUE: cat, CT_SANS_SEGFORMER: '1', ENTREE_TRACE: TRACE,
    PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8', WORKSHOP_NOIDLE: '1',
  }, extra || {});
}
function httpReq(port, method, p, corps) {
  return new Promise((ok, ko) => {
    const d = corps == null ? null : Buffer.from(JSON.stringify(corps));
    const req = http.request({
      host: '127.0.0.1', port, method, path: p,
      headers: Object.assign({ Host: '127.0.0.1:' + port, Origin: 'http://127.0.0.1:' + port }, d ? { 'Content-Type': 'application/json', 'Content-Length': d.length } : {}),
    }, (res) => {
      let t = ''; res.setEncoding('utf8'); res.on('data', (c) => { t += c; });
      res.on('end', () => { let j; try { j = JSON.parse(t); } catch (e) { j = { brut: t }; } ok({ code: res.statusCode, j }); });
    });
    req.setTimeout(180000, () => { req.destroy(); ko(new Error('délai ' + method + ' ' + p)); });
    req.on('error', ko);
    if (d) req.end(d); else req.end();
  });
}
function cli(cat, commande, entree, origine, ordre) {
  return new Promise((ok, ko) => {
    const args = ['-B', '-X', 'utf8', CLI, commande, '--json', '--origine', origine || 'cli'];
    if (commande !== 'gestes') args.push('--entree', '-');
    if (ordre) args.push('--ordre-de-steve', ordre);
    const p = spawn(PY, args, { cwd: ENGINE, env: envDe(cat), windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.on('error', () => {});
    const timer = setTimeout(() => { p.kill(); ko(new Error('délai ' + commande)); }, 180000);
    p.on('close', () => {
      clearTimeout(timer);
      const line = String(out).trim().split(/\r?\n/).pop() || '';
      try { ok({ j: JSON.parse(line), err }); }
      catch (e) { ko(new Error(commande + ' illisible\n' + out.slice(0, 400) + '\n' + err.slice(0, 400))); }
    });
    if (commande !== 'gestes') p.stdin.end(JSON.stringify(entree || {}));
  });
}
function lire(p) {
  let t = fs.readFileSync(p, 'utf8');
  if (t.charCodeAt(0) === 0xFEFF) t = t.slice(1);
  return JSON.parse(t);
}
function compter(base, cat) {
  let n = 0;
  for (const racine of [cat, path.join(base, 'Archives')]) {
    if (!fs.existsSync(racine)) continue;
    const rec = (d) => { for (const nom of fs.readdirSync(d)) { const p = path.join(d, nom); if (fs.statSync(p).isDirectory()) rec(p); else n++; } };
    rec(racine);
  }
  return n;
}
function echapper(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function remplacerChemin(s, chemin, token) {
  if (!chemin) return s;
  for (const f of [chemin, chemin.replace(/\\/g, '/')]) s = s.replace(new RegExp(echapper(f), 'gi'), token);
  return s;
}
function masquerChaine(s, cat, archives) {
  s = remplacerChemin(s, archives, 'ARCHIVES');
  s = remplacerChemin(s, cat, 'RACINE');
  s = s.replace(/\d{4}-\d{2}-\d{2}[T_ ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?/g, 'DATE');
  s = s.replace(/\d{4}-\d{2}-\d{2}_\d{6}(?:_\d+)?/g, 'STAMP');
  s = s.replace(/\d{4}-\d{2}-\d{2}/g, 'JOUR');
  return s;
}
function masquer(o, cat, archives) {
  if (typeof o === 'string') return masquerChaine(o, cat, archives);
  if (Array.isArray(o)) return o.map((v) => masquer(v, cat, archives));
  if (o && typeof o === 'object') {
    const r = {};
    for (const k of Object.keys(o).sort()) {
      if (k === 'ordre') continue;
      if (k === 'par' || k === 'origine') { r[k] = 'X'; continue; }
      if (k === 'date' && typeof o[k] === 'string') { r[k] = 'DATE'; continue; }
      r[k] = masquer(o[k], cat, archives);
    }
    return r;
  }
  return o;
}
function arbre(base, cat) {
  const archives = path.join(base, 'Archives');
  const fichiers = [];
  const walk = (racine, token) => {
    if (!fs.existsSync(racine)) return;
    const rec = (d) => {
      for (const nom of fs.readdirSync(d)) {
        const p = path.join(d, nom);
        if (fs.statSync(p).isDirectory()) rec(p);
        else fichiers.push({ p, rel: token + '/' + path.relative(racine, p).replace(/\\/g, '/') });
      }
    };
    rec(racine);
  };
  walk(cat, 'RACINE');
  walk(archives, 'ARCHIVES');
  // Deux gestes dans la même seconde reçoivent le suffixe _2 ; à une seconde d'écart, un autre horodatage.
  // On groupe par chemin masqué, puis on numérote dans l'ordre du nom (donc dans l'ordre du temps).
  const reS = /\d{4}-\d{2}-\d{2}_\d{6}(?:_\d+)?/g;
  const contenuDe = (f) => {
    const ext = path.extname(f.p).toLowerCase();
    if (['.png', '.jpg', '.jpeg', '.glb'].includes(ext)) return crypto.createHash('md5').update(fs.readFileSync(f.p)).digest('hex');
    if (ext === '.json') {
      try { return JSON.stringify(masquer(lire(f.p), cat, archives)); }
      catch (e) { return masquerChaine(fs.readFileSync(f.p, 'utf8'), cat, archives); }
    }
    return masquerChaine(fs.readFileSync(f.p).toString('utf8'), cat, archives);
  };
  const groupes = new Map();
  for (const f of fichiers) {
    const rel = f.rel.replace(reS, 'STAMP').replace(/\d{4}-\d{2}-\d{2}/g, 'JOUR');
    if (!groupes.has(rel)) groupes.set(rel, []);
    groupes.get(rel).push(f);
  }
  const out = {};
  for (const [rel, liste] of groupes) {
    liste.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    liste.forEach((f, i) => {
      const cle = liste.length === 1 ? rel : rel.replace(/STAMP/g, 'STAMP' + i);
      if (out[cle]) throw new Error('collision ' + cle);
      out[cle] = contenuDe(f);
    });
  }
  return out;
}
function assertEgal(a, b, titre) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa === sb) return;
  let i = 0; while (i < sa.length && sa[i] === sb[i]) i++;
  throw new Error(titre + '\nA …' + sa.slice(Math.max(0, i - 100), i + 160) + '\nB …' + sb.slice(Math.max(0, i - 100), i + 160));
}
function assertArbre(a, b) {
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (ka.join('\n') !== kb.join('\n')) {
    const sb = new Set(kb), sa = new Set(ka);
    throw new Error('arbre\npage seul : ' + ka.filter((k) => !sb.has(k)).slice(0, 12).join(' | ') + '\ncli seul : ' + kb.filter((k) => !sa.has(k)).slice(0, 12).join(' | '));
  }
  for (const k of ka) if (a[k] !== b[k]) throw new Error('contenu ' + k + '\n' + String(a[k]).slice(0, 240) + '\n---\n' + String(b[k]).slice(0, 240));
}
function lancer(script, env, log) {
  const flux = fs.createWriteStream(log);
  const p = spawn(process.execPath, [script], { cwd: ENGINE, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.pipe(flux); p.stderr.pipe(flux);
  p.log = log;
  return p;
}
async function attendre(port, qui) {
  for (let i = 0; i < 40; i++) {
    try { const r = await httpReq(port, 'GET', '/api/ping'); if (r.code === 200) return; } catch (e) { /* pas encore */ }
    await dodo(200);
  }
  throw new Error(qui + ' muet');
}
function listerIds(cat) {
  const f = path.join(os.tmpdir(), 'lot5a-lister-' + process.pid + '.js');
  fs.writeFileSync(f, "process.env.GROK_CATALOGUE = process.argv[2]; const c = require(process.argv[3]); process.stdout.write(JSON.stringify(c.listerArticles({ rayon: 'Vetements' }).map(x => x.id)));");
  const r = spawnSync(process.execPath, [f, cat, path.join(ENGINE, 'Workshop', 'Core', 'catalogue.js')], { encoding: 'utf8' });
  if (r.status) throw new Error(r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}
function verifierDossier(dossier) {
  const r = spawnSync(PY, ['-B', '-X', 'utf8', path.join(GARDE, 'verifier_vetement.py'), dossier, '--json'], { encoding: 'utf8' });
  const o = JSON.parse(r.stdout || 'null');
  if (!o || !o.bloquants) throw new Error(r.stderr || r.stdout);
  return o;
}
function pasDeReste(cat) {
  const mauvais = [];
  const rec = (d) => {
    if (!fs.existsSync(d)) return;
    for (const nom of fs.readdirSync(d)) {
      if (nom.startsWith('.en-cours') || nom.startsWith('.final-tmp')) mauvais.push(nom);
      const p = path.join(d, nom);
      if (fs.statSync(p).isDirectory()) rec(p);
    }
  };
  rec(cat);
  assert.deepStrictEqual(mauvais, []);
}
function numEssai(n) { return Number((String(n).match(/^v(\d+)/) || [])[1] || 0); }

function faireAppel(mode, port, gestes) {
  return async function appel(fonction, entree, ordre) {
    const g = gestes.find((x) => x.fonction === fonction);
    if (!g) throw new Error('geste inconnu ' + fonction);
    if (mode === 'page') {
      const parts = g.route.split(' ');
      const r = await httpReq(port, parts[0], '/api/' + parts.slice(1).join(' '), entree);
      return r.j;
    }
    const r = await cli(appel.cat, g.commande, entree, mode === 'tri' ? 'tri' : 'cli', ordre || '');
    return r.j;
  };
}

async function scenario(appel, opt) {
  opt = opt || {};
  const etapes = [];
  const noter = async (nom, fn) => {
    console.log('  ' + (opt.mode || '') + ' ' + nom);
    const j = await fn();
    etapes.push({ nom, j: JSON.parse(JSON.stringify(j)) });
    return j;
  };
  const photo = path.join(appel.cat, 'essai-lot5a', 'tshirt_boxer_reference.jpg');
  const creer = await noter('creer_brouillon', () => appel('creer_brouillon', { type: 'vetement', nom: 'tenue essai', entrees: { photo } }));
  assert.strictEqual(creer.ok, true, JSON.stringify(creer).slice(0, 400));
  const shirt = creer.crees.find((x) => x.id === 't_shirt_blanc');
  const boxer = creer.crees.find((x) => x.id === 'boxer_gris');
  assert.ok(shirt && boxer, 'pièces ' + creer.crees.map((x) => x.id + '=' + (lire(path.join(x.ref, 'fiche.json')).emplacement)).join(', '));
  assert.strictEqual(lire(path.join(shirt.ref, 'fiche.json')).emplacement, 'Haut');
  assert.strictEqual(lire(path.join(boxer.ref, 'fiche.json')).emplacement, 'SousVetementBas');
  const essaisNoms = fs.readdirSync(path.join(shirt.ref, 'Essais', shirt.essai)).sort();
  assert.deepStrictEqual(essaisNoms, ['apercu.png', 'rapport.json']);
  assert.strictEqual(lire(path.join(shirt.ref, 'Essais', shirt.essai, 'rapport.json')).message, 'moteur simulé, aucun vêtement 3D');

  await noter('garder', () => appel('garder', { ref: shirt.ref, essai: shirt.essai }));
  await noter('refaire', () => appel('refaire', { ref: shirt.ref, consignes: '' }));
  const refus = await noter('entrer_refuse', () => appel('entrer_au_catalogue', { ref: shirt.ref }));
  assert.strictEqual(refus.ok, false);
  assert.strictEqual(refus.erreur, 'entrée refusée : licence absente');
  const controle = verifierDossier(shirt.ref);
  assert.ok(controle.bloquants.every((b) => refus.erreur.includes(b)), refus.erreur + ' / ' + controle.bloquants.join(' ; '));

  await noter('corriger', () => appel('corriger', {
    ref: boxer.ref,
    champs: { nom: 'Boxer gris court', emplacement: 'SousVetementBas', licence: 'maison', tags: 'gris,sous-vetement' },
    note: 'corrigé',
  }));
  await noter('corriger_shirt', () => appel('corriger', { ref: shirt.ref, champs: { licence: 'maison' }, note: 'licence' }));
  const ch = await noter('creer_description', () => appel('creer_brouillon', { type: 'vetement', nom: 'chaussettes blanches', entrees: { description: 'chaussettes blanches' } }));
  assert.strictEqual(ch.ok, true, JSON.stringify(ch).slice(0, 300));
  const ficheCh = lire(path.join(ch.crees[0].ref, 'fiche.json'));
  assert.strictEqual(ficheCh.emplacement, 'Chaussettes');
  assert.ok(!ficheCh.decoupe);
  assert.ok(!fs.existsSync(path.join(ch.crees[0].ref, 'Sources', 'references', 'decoupe.png')));
  const shirtAvant = fs.readFileSync(path.join(shirt.ref, 'fiche.json'));
  await noter('jeter', () => appel('jeter', { ref: ch.crees[0].ref, raison: 'essai' }));
  assert.ok(!fs.existsSync(ch.crees[0].ref));
  assert.ok(fs.existsSync(shirt.ref) && fs.existsSync(boxer.ref));
  assert.ok(shirtAvant.equals(fs.readFileSync(path.join(shirt.ref, 'fiche.json'))));
  if (opt.apresBrouillons) await opt.apresBrouillons({ shirt, boxer });

  const nAvant = compter(appel.base, appel.cat);
  const e1 = await noter('entrer', () => appel('entrer_au_catalogue', { ref: shirt.ref }));
  assert.strictEqual(e1.ok, true, JSON.stringify(e1).slice(0, 300));
  assert.strictEqual(e1.statut, 'a-valider');
  await noter('entrer_v2', () => appel('entrer_au_catalogue', { ref: shirt.ref }));
  const eb = await noter('entrer_boxer', () => appel('entrer_au_catalogue', { ref: boxer.ref }));
  assert.strictEqual(eb.statut, 'a-valider');
  const article = e1.article || e1.chemin;
  const essais = fs.readdirSync(path.join(article, 'Essais')).filter((n) => /^v\d+/.test(n)).sort((a, b) => numEssai(a) - numEssai(b));
  assert.strictEqual(essais.length, 2, essais.join(' | '));
  if (opt.apresEntree) await opt.apresEntree({ shirt: article, boxer: eb.article });
  if (opt.stopAvantValider) return { etapes, shirt, boxer, article, nAvant };
  await noter('valider', () => appel('valider', { ref: article, version: essais[0] }, 'oui Steve'));
  await noter('valider_autre', () => appel('valider', { ref: article, version: essais[1] }, 'oui Steve'));
  const ret = await noter('retirer_oui', () => appel('retirer_oui', { ref: article }, 'oui Steve'));
  assert.strictEqual(ret.ok, true, JSON.stringify(ret).slice(0, 300));
  assert.strictEqual(ret.statut, 'a-valider');
  assert.strictEqual(ret.version_retenue, '');
  assert.ok(!fs.existsSync(path.join(article, 'Final')));
  assert.ok(fs.readdirSync(article).some((n) => n.startsWith('Final.')));
  assert.ok(fs.readdirSync(article).some((n) => /^fiche\.\d{4}-\d{2}-\d{2}_\d{6}/.test(n)));
  assert.ok(compter(appel.base, appel.cat) >= nAvant, 'des fichiers ont disparu');
  const fiche = lire(path.join(article, 'fiche.json'));
  assert.strictEqual(fiche.statut, 'a-valider');
  assert.strictEqual(fiche.version_retenue, '');
  return { etapes, shirt, boxer, article, nAvant };
}

// Migration du Catalogue (13 déc. 2026) : les empreintes du 5a (12 déc.) gardent l'ancienne arborescence. trad.prefixes traduit un
// chemin ancien vers son nouveau dossier (null = parti hors de ce dossier : Archives ou autre tiroir). Les fichiers dont la migration a
// réécrit les chemins écrits dedans sont comparés à leur empreinte SHA-256 d'après la migration (empreintes-migration-2026-12-13.json).
const TRAD_GARDE = { prefixes: [['Vetements\\', path.join(GARDE, 'Garments')], ['Equipement\\', path.join(GARDE, 'Gear')], ['Sous-tenue\\', path.join(GARDE, 'Underwear')],
  ['MetaHuman\\vetements.json', path.join(GARDE, 'vetements.json')], ['MetaHuman\\', null], ['Coiffures\\', null]] };
const tradBase = (voix) => ({ prefixes: [['voix\\', voix]] });
const MIGRES = JSON.parse(fs.readFileSync(path.join(__dirname, 'empreintes-migration-2026-12-13.json'), 'utf8')).fichiers;
function empreintes(avantFichier, dossier, permis, trad) {
  const texte = fs.readFileSync(avantFichier, 'utf8').replace(/^\uFEFF/, '');
  const diffs = [];
  const vus = new Set();
  const migres = [];
  for (const ligne of texte.split(/\r?\n/)) {
    if (!ligne) continue;
    const parts = ligne.split('\t');
    const rel = parts[0];
    let p = path.join(dossier, rel);
    const pre = trad && trad.prefixes.find(([o]) => rel.toLowerCase().startsWith(o.toLowerCase()));
    if (pre && pre[1] === null) continue;
    if (pre) p = path.join(pre[1], rel.slice(pre[0].length));
    vus.add(path.relative(dossier, p).toLowerCase());
    const cleMig = path.relative(ENGINE, p).split(path.sep).join('/');
    if (trad && MIGRES[cleMig]) {
      if (!fs.existsSync(p)) diffs.push('manque ' + rel);
      else if (crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== MIGRES[cleMig]) diffs.push('sha256-migration ' + rel);
      else migres.push(rel);
      continue;
    }
    if (!fs.existsSync(p)) { diffs.push('manque ' + rel); continue; }
    const st = fs.statSync(p);
    if (st.size !== Number(parts[1])) diffs.push('taille ' + rel);
    const date = Date.parse(parts[2]);
    if (Number.isFinite(date) && Math.abs(st.mtimeMs - date) > 50) diffs.push('date ' + rel);
    if (parts[3]) {
      const h = crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex').toUpperCase();
      if (h !== parts[3].toUpperCase()) diffs.push('md5 ' + rel);
    }
  }
  const walk = (d) => {
    for (const nom of fs.readdirSync(d)) {
      const p = path.join(d, nom);
      if (fs.statSync(p).isDirectory()) walk(p);
      else {
        const rel = path.relative(dossier, p);
        if (!vus.has(rel.toLowerCase())) diffs.push('nouveau ' + rel);
      }
    }
  };
  if (fs.existsSync(dossier)) walk(dossier);
  const reste = diffs.filter((d) => {
    const rel = d.replace(/^(manque|taille|date|md5|nouveau|sha256-migration)\s+/, '');
    const base = path.basename(rel).toLowerCase();
    return !(permis && permis.has(base));
  });
  const ignores = diffs.filter((d) => !reste.includes(d));
  if (ignores.length) console.log('  permis : ' + ignores.join(' ; '));
  if (migres.length) console.log('  réécrits par la migration du Catalogue (identiques à leur empreinte d\'après migration) : ' + migres.length);
  assert.deepStrictEqual(reste, [], dossier);
}

(async () => {
  const libre = ramLibreGo();
  console.log('RAM libre Go ' + libre);
  if (!(libre >= 1.5)) throw new Error('RAM libre sous 1,5 Go : arrêt');
  const photoAvant = fs.statSync(PHOTO);
  try { fs.unlinkSync(TRACE); } catch (e) { /* pas encore */ }
  const reelArchives = path.join(ENGINE, 'Archives');
  const archivesAvant = fs.existsSync(reelArchives);

  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const serveur = fs.readFileSync(path.join(__dirname, 'serveur.js'), 'utf8');
  assert.ok(!/fiche\.json|Essais|writeFile|mkdir|appendFile|createWriteStream/.test(serveur), 'serveur.js écrit ou cite un article');
  assert.ok(serveur.includes('/api/cabine.js') && serveur.includes('moduleOutil'));
  const mod = require('./serveur.js');
  assert.strictEqual(typeof mod.module, 'function');
  assert.strictEqual(typeof mod.module().route, 'function');
  assert.ok(html.includes('aperçu simulé, aucun vêtement 3D'));
  assert.ok(html.includes('lienTri') && html.includes('voir dans le tri'));
  assert.ok(!html.includes('/api/valider') && !html.includes('/api/retirer'));
  const appels = [];
  const re = /api\(\s*(['"])(\/api\/[^'"]+)\1(\s*,)?/g;
  let mm;
  while ((mm = re.exec(html))) appels.push({ method: mm[3] ? 'POST' : 'GET', chemin: mm[2].split('?')[0] });
  assert.ok(appels.length > 8, 'appels de la page');
  const g0 = await cli(os.tmpdir(), 'gestes', {}, 'cli');
  const gestes = g0.j.gestes;
  assert.ok(gestes.every((g) => g.commande && g.fonction && g.route));
  const routes = new Set(gestes.map((g) => g.route));
  for (const a of appels) {
    if (a.chemin === '/api/noyau/suggestions') continue;
    const route = a.method + ' ' + a.chemin.replace(/^\/api\//, '');
    assert.ok(routes.has(route), 'page sans geste : ' + route);
  }
  assert.ok(html.includes('/api/cabine.js'));
  for (const f of [CLI, path.join(__dirname, 'crazythreads_lib.py'), path.join(__dirname, 'serveur.js'), path.join(__dirname, 'index.html'), path.join(ENGINE, 'Workshop', 'Core', 'entree_catalogue.py')]) {
    const t = fs.readFileSync(f, 'utf8').toLowerCase();
    for (const mot of ['meshy.ai', 'api.meshy', 'tripo3d', 'platform.tripo', 'api.tripo']) assert.ok(!t.includes(mot), mot + ' dans ' + f);
  }
  cas('(a) routes, page, commande ; serveur.js n\'écrit pas le Catalogue');

  const nodeRacine = (env) => {
    const e = Object.assign({}, process.env);
    delete e.GROK_CATALOGUE; delete e.GROK_DONNEES;
    Object.assign(e, env);
    const r = spawnSync(process.execPath, ['-e', "process.stdout.write(require('./Workshop/Core/catalogue.js').racine())"], { cwd: ENGINE, env: e, encoding: 'utf8' });
    if (r.status) throw new Error(r.stderr);
    return r.stdout;
  };
  const pyRacine = (env) => {
    const e = Object.assign({}, process.env, { PYTHONDONTWRITEBYTECODE: '1' });
    delete e.GROK_CATALOGUE; delete e.GROK_DONNEES;
    Object.assign(e, env);
    const code = 'import sys; sys.path.insert(0, ' + JSON.stringify(path.join(ENGINE, 'Workshop', 'Core').replace(/\\/g, '/')) + '); import entree_catalogue as E; sys.stdout.write(E.racine())';
    const r = spawnSync(PY, ['-B', '-X', 'utf8', '-c', code], { cwd: ENGINE, env: e, encoding: 'utf8' });
    if (r.status) throw new Error(r.stderr);
    return r.stdout;
  };
  for (const [env, nom] of [
    [{}, 'rien'],
    [{ GROK_CATALOGUE: '' }, 'vide'],
    [{ GROK_CATALOGUE: path.join(os.tmpdir(), 'lot5a-parite-cat') }, 'catalogue'],
    [{ GROK_DONNEES: path.join(os.tmpdir(), 'lot5a-parite-donnees') }, 'donnees'],
  ]) {
    assert.strictEqual(nodeRacine(env).toLowerCase(), pyRacine(env).toLowerCase(), nom);
  }
  cas('(h) parité de racine');

  const page = depot(), cliDep = depot(), triDep = depot(), indep = depot(), moteurs = depot();
  const port = await portLibre();
  const triPort = await portLibre();
  const logCt = path.join(page.base, 'serveur.txt');
  const logTri = path.join(triDep.base, 'tri.txt');
  const srv = lancer(path.join(__dirname, 'serveur.js'), envDe(page.cat, { WORKSHOP_PORT: String(port) }), logCt);
  const tri = lancer(path.join(ENGINE, 'Tools', 'Catalogue', 'TriCatalogue', 'serveur.js'), envDe(triDep.cat, {
    TRI_PORT: String(triPort), TRI_NOIDLE: '1', TRI_JOURNAL: path.join(triDep.base, 'journal.txt'),
    TRI_ROOTS: page.cat + ';' + triDep.cat, GROK_DONNEES: path.join(triDep.base, 'donnees'),
  }), logTri);
  let exitCode = 0;
  try {
    await attendre(port, 'CrazyThreads');
    await attendre(triPort, 'tri');
    const gestesPage = gestes;
    const appelPage = faireAppel('page', port, gestesPage);
    appelPage.cat = page.cat; appelPage.base = page.base;
    const idsCaches = async (cat) => {
      const ids = new Set(listerIds(cat));
      const vet = await httpReq(port, 'GET', '/api/vetements');
      const triL = await httpReq(triPort, 'GET', '/api/articles?statut=tous&dossier=' + encodeURIComponent(cat));
      return {
        ids,
        vet: new Set((vet.j.vetements || []).map((v) => v.id)),
        tri: new Set((Array.isArray(triL.j) ? triL.j : []).map((a) => a.id)),
        triStatut: Object.fromEntries((Array.isArray(triL.j) ? triL.j : []).map((a) => [a.id, a.statut])),
        mentions: (vet.j.vetements || []).filter((v) => v.id === 't_shirt_blanc' || v.id === 'boxer_gris').map((v) => v.mention),
      };
    };
    console.log('scénario page');
    const resPage = await scenario(appelPage, {
      mode: 'page',
      apresBrouillons: async () => {
        const v = await idsCaches(page.cat);
        assert.ok(!v.ids.has('t_shirt_blanc') && !v.ids.has('boxer_gris'), 'listerArticles voit un brouillon');
        assert.ok(!v.vet.has('t_shirt_blanc') && !v.vet.has('boxer_gris'));
        assert.ok(!v.tri.has('t_shirt_blanc') && !v.tri.has('boxer_gris'), 'le tri voit un brouillon');
      },
      apresEntree: async () => {
        const v = await idsCaches(page.cat);
        assert.ok(v.ids.has('t_shirt_blanc') && v.ids.has('boxer_gris'));
        assert.ok(v.vet.has('t_shirt_blanc') && v.vet.has('boxer_gris'));
        assert.strictEqual(v.triStatut.t_shirt_blanc, 'a-valider');
        assert.strictEqual(v.triStatut.boxer_gris, 'a-valider');
        assert.ok(v.mentions.every((m) => m === 'aperçu simulé, aucun vêtement 3D'));
      },
    });
    cas('(c) (d) (g) (j) photo, brouillons, entrée, aperçu simulé');

    console.log('scénario cli');
    const appelCli = faireAppel('cli', 0, gestes);
    appelCli.cat = cliDep.cat; appelCli.base = cliDep.base;
    const resCli = await scenario(appelCli, { mode: 'cli' });
    const masqueEtapes = (res, cat, base) => res.etapes.map((e) => ({ nom: e.nom, j: masquer(e.j, cat, path.join(base, 'Archives')) }));
    assertEgal(masqueEtapes(resPage, page.cat, page.base), masqueEtapes(resCli, cliDep.cat, cliDep.base), 'JSON page / cli');
    assertArbre(arbre(page.base, page.cat), arbre(cliDep.base, cliDep.cat));
    cas('(b) (e) même JSON et même arbre, v2 et Final daté, rien supprimé');

    const ficheCli = path.join(resCli.article, 'fiche.json');
    const avantOctets = fs.readFileSync(ficheCli);
    const sans = await cli(cliDep.cat, 'valider', { ref: resCli.article, version: '' }, 'cli', '');
    assert.strictEqual(sans.j.ok, false);
    assert.ok(sans.j.erreur.includes('--ordre-de-steve'));
    const sans2 = await cli(cliDep.cat, 'retirer', { ref: resCli.article }, 'cli', '');
    assert.strictEqual(sans2.j.ok, false);
    assert.ok(avantOctets.equals(fs.readFileSync(ficheCli)));
    const hist = lire(ficheCli).historique.filter((h) => h.geste === 'valider');
    assert.ok(hist.length >= 1 && hist.every((h) => h.ordre === 'oui Steve'));
    cas('(f) valider et retirer sans ordre de Steve n\'écrivent rien');

    console.log('scénario tri');
    const appelTri = faireAppel('tri', 0, gestes);
    appelTri.cat = triDep.cat; appelTri.base = triDep.base;
    const resTri = await scenario(appelTri, { mode: 'tri', stopAvantValider: true });
    const garder = await httpReq(triPort, 'POST', '/api/garder', { chemin: resTri.article });
    assert.strictEqual(garder.j.ok, true, JSON.stringify(garder.j));
    assert.strictEqual(lire(path.join(resTri.article, 'fiche.json')).statut, 'retenu');
    const ann = await httpReq(triPort, 'POST', '/api/annuler', {});
    assert.strictEqual(ann.j.ok, true, JSON.stringify(ann.j));
    const apres = lire(path.join(resTri.article, 'fiche.json'));
    assert.strictEqual(apres.statut, 'a-valider');
    assert.strictEqual(apres.version_retenue, '');
    const lignes = fs.readFileSync(TRACE, 'utf8').split(/\r?\n/).filter(Boolean);
    for (const fn of ['creer_brouillon', 'garder', 'refaire', 'corriger', 'jeter', 'entrer_au_catalogue', 'valider', 'retirer_oui']) {
      const origines = new Set(lignes.filter((l) => l.split('\t')[1] === fn).map((l) => l.split('\t')[2]));
      assert.ok(origines.has('page') && origines.has('cli') && origines.has('tri'), fn + ' ' + [...origines].join(','));
    }
    cas('(b) trace : page, cli et tri appellent les mêmes fonctions');

    console.log('indépendance');
    const seul = await cli(indep.cat, 'creer', { type: 'vetement', nom: 'tenue', entrees: { photo: path.join(indep.cat, 'essai-lot5a', 'tshirt_boxer_reference.jpg') } }, 'cli');
    const box = seul.j.crees.find((x) => x.id === 'boxer_gris');
    const tee = seul.j.crees.find((x) => x.id === 't_shirt_blanc');
    const teeOctets = fs.readFileSync(path.join(tee.ref, 'fiche.json'));
    const jet = await cli(indep.cat, 'jeter', { ref: box.ref, raison: 'un seul' }, 'cli');
    assert.strictEqual(jet.j.ok, true, JSON.stringify(jet.j));
    assert.ok(!fs.existsSync(box.ref) && fs.existsSync(jet.j.archive));
    assert.ok(teeOctets.equals(fs.readFileSync(path.join(tee.ref, 'fiche.json'))));
    cas('(c) jeter le boxer laisse le t-shirt intact');

    const corr = async (entree, empl) => {
      const r = await cli(moteurs.cat, 'creer', entree, 'cli');
      assert.strictEqual(r.j.ok, true, JSON.stringify(r.j).slice(0, 300));
      assert.strictEqual(lire(path.join(r.j.crees[0].ref, 'fiche.json')).emplacement, empl);
    };
    await corr({ type: 'vetement', nom: 'piece', entrees: { description: 'manteau noir', pieces: [{ nom: 'piece unie', emplacement: 'Haut', coche: true }] } }, 'Veste');
    await corr({ type: 'vetement', nom: 'piece', entrees: { description: 'un manteau', pieces: [{ nom: 'Boxer gris', emplacement: 'Haut', coche: true }] } }, 'SousVetementBas');
    await corr({ type: 'vetement', nom: 'piece', entrees: { description: 't-shirt blanc et boxer gris', pieces: [{ nom: 'piece', emplacement: 'Haut', coche: true }] } }, 'Haut');
    cas('(c) la description corrige un manteau, pas un boxer, pas les deux pièces à la fois');

    for (const [moteur, bout] of [['coque_metahuman', 'aucun vêtement 3D'], ['a_definir_ample', 'fabrication à définir']]) {
      const r = await cli(moteurs.cat, 'creer', { type: 'vetement', nom: 'essai ' + moteur, entrees: { description: 'chapeau rond', moteur } }, 'cli');
      assert.strictEqual(r.j.ok, false, moteur);
      assert.ok(r.j.erreur.includes(bout), r.j.erreur);
    }
    pasDeReste(moteurs.cat);
    cas('(j) coque_metahuman et pièce ample refusés, rien laissé');

    const reseau = path.join(os.tmpdir(), 'lot5a-reseau-' + process.pid + '.py');
    fs.writeFileSync(reseau, [
      'import os, sys, socket, tempfile, shutil',
      'os.environ["CT_SANS_SEGFORMER"] = "1"',
      'os.environ["PYTHONDONTWRITEBYTECODE"] = "1"',
      'base = tempfile.mkdtemp(prefix="lot5a-reseau-")',
      'os.environ["GROK_CATALOGUE"] = os.path.join(base, "catalogue")',
      'os.makedirs(os.environ["GROK_CATALOGUE"])',
      'def bloque(*a, **k):',
      '    raise OSError("reseau interdit")',
      'socket.socket.connect = bloque',
      'socket.create_connection = bloque',
      'sys.path[:0] = [r"' + path.join(ENGINE, 'Tools', 'Characters', 'CrazyThreads') + '", r"' + path.join(ENGINE, 'Workshop', 'Core') + '", r"' + GARDE + '"]',
      'import crazythreads_lib',
      'import entree_catalogue as E',
      'st, o = E.executer("creer_brouillon", {"type": "vetement", "nom": "chaussettes blanches", "entrees": {"description": "chaussettes blanches"}}, "cli")',
      'assert o.get("ok"), o',
      'shutil.rmtree(base, ignore_errors=True)',
      'print("reseau ok")',
    ].join('\n'), 'utf8');
    const netRun = spawnSync(PY, ['-B', '-X', 'utf8', reseau], { encoding: 'utf8', cwd: ENGINE });
    assert.strictEqual(netRun.status, 0, netRun.stdout + '\n' + netRun.stderr);
    cas('(j) aucun appel réseau pendant un brouillon');

    const photoApres = fs.statSync(PHOTO);
    assert.strictEqual(photoAvant.size, photoApres.size);
    assert.strictEqual(photoAvant.mtimeMs, photoApres.mtimeMs);
    assert.strictEqual(fs.existsSync(reelArchives), archivesAvant);
    cas('la photo d\'essai et les vraies archives n\'ont pas bougé');

    if (fs.existsSync(path.join(GARDE, '__pycache__'))) fs.rmSync(path.join(GARDE, '__pycache__'), { recursive: true, force: true });
    empreintes(path.join(EMP, 'garde-robe-avant.txt'), GARDE, PERMIS_GARDE, TRAD_GARDE);
    empreintes(path.join(EMP, 'vivian-avant.txt'), path.join(ENGINE, 'Catalog', 'Characters', 'BaseModels', 'Female'), null, tradBase(path.join(ENGINE, 'Catalog', 'Characters', 'Voices', 'Cast', 'Vivian')));
    empreintes(path.join(EMP, 'orlando-avant.txt'), path.join(ENGINE, 'Catalog', 'Characters', 'BaseModels', 'Male'), null, tradBase(path.join(ENGINE, 'Catalog', 'Characters', 'Voices', 'Cast', 'Orlando')));
    empreintes(path.join(EMP, 'base-femme-avant.txt'), path.join(ENGINE, 'Outils', 'MetaHuman', 'SoulForge', 'Content', 'Personnages', 'Base_Femme'), null);
    empreintes(path.join(EMP, 'base-homme-avant.txt'), path.join(ENGINE, 'Outils', 'MetaHuman', 'SoulForge', 'Content', 'Personnages', 'Base_Homme'), null);
    if (fs.existsSync(path.join(GARDE, '__pycache__'))) fs.rmSync(path.join(GARDE, '__pycache__'), { recursive: true, force: true });
    if (fs.existsSync(path.join(GARDE, '__pycache__'))) fs.rmSync(path.join(GARDE, '__pycache__'), { recursive: true, force: true });
    cas('(k) vrais dossiers identiques, hors fichiers permis');
    console.log('\n' + nOk + ' cas ok');
  } catch (e) {
    exitCode = 1;
    console.error('ÉCHEC', e);
    for (const f of [logCt, logTri]) {
      try { console.error('--- ' + f + '\n' + fs.readFileSync(f, 'utf8').slice(-1500)); } catch (e2) { /* */ }
    }
  } finally {
    try { srv.kill(); } catch (e) { /* */ }
    try { tri.kill(); } catch (e) { /* */ }
    if (!exitCode) { for (const d of depots) { try { fs.rmSync(d.base, { recursive: true, force: true }); } catch (e) { /* */ } } }
    else console.error('dépôts gardés : ' + depots.map((d) => d.base).join(' '));
    process.exitCode = exitCode;
  }
})().catch((e) => { console.error('ÉCHEC', e); process.exitCode = 1; });
